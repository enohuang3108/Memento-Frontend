/**
 * 投影牆輪播。`reduceSlideshow` 是純函式，決定要播哪張、該預載哪張；
 * `Slideshow` 負責計時與載入圖片，兩者都不碰 DOM。
 */

export const SLIDE_MS = 5_000;
export const LOAD_TIMEOUT_MS = 20_000;
/** 舊版後端重啟後會把整個資料夾逐張補送，最多要等一輪 Drive 同步 */
export const LEGACY_SYNC_MS = 20_000;
/** 保留最近播過的幾張在記憶體裡，斷網時拿來輪播 */
export const POOL_SIZE = 20;

const FAILURE_COOLDOWN_MS = 15_000;
const MAX_COOLDOWN_MS = 5 * 60_000;
const MAX_PAUSE_MS = 30_000;
/** 剛上傳的照片 Drive 可能還沒產生縮圖，先保住優先權多試幾次 */
const FRESH_ATTEMPTS = 3;

export interface WallPhoto {
  /** driveFileId；後端重啟後 id 可能會變，這個不會 */
  key: string;
  src: string;
  fallbackSrc: string;
  uploadedAt: number;
}

interface Shown {
  key: string;
  src: string;
}

interface Slot extends Shown {
  triedFallback: boolean;
  ready: boolean;
}

interface Failure {
  count: number;
  retryAt: number;
}

/**
 * fresh：剛上傳的下一張。shuffle：隨機的下一張。
 * rescue：前兩個都載不到時，從播過的照片裡拿一張頂著。
 */
type SlotName = "fresh" | "shuffle" | "rescue";
const SLOT_ORDER: SlotName[] = ["fresh", "shuffle", "rescue"];

export interface SlideshowState {
  photos: ReadonlyMap<string, WallPhoto>;
  /** 收到過完整清單，之後才分得出哪些是新照片 */
  hasFullList: boolean;
  /** 這個時間之前，從 Drive 同步進來的照片都當成舊照片；0 = 沒在同步 */
  syncingUntil: number;
  fresh: readonly string[];
  played: ReadonlySet<string>;
  current: Shown | null;
  shownAt: number;
  /** 時間到了但下一張還沒載好 */
  due: boolean;
  /** 已經多等了一輪 */
  overdue: boolean;
  slots: Readonly<Record<SlotName, Slot | null>>;
  /** 最近播過的，越後面越新 */
  pool: readonly Shown[];
  failures: ReadonlyMap<string, Failure>;
  failureStreak: number;
  pausedUntil: number;
  seed: number;
}

/**
 * complete：清單完整，不在裡面的就是被刪了。
 * cleared：後端確認資料夾已經清空，空清單只有在這時才清牆。
 * syncing：後端還在同步。unknown：舊版後端，不知道清單完不完整。
 */
export type ListCompleteness = "complete" | "cleared" | "syncing" | "unknown";

export type SlideshowAction = { now: number } & (
  | {
      type: "list";
      photos: readonly WallPhoto[];
      completeness: ListCompleteness;
    }
  | { type: "added"; photo: WallPhoto; fromSync: boolean }
  | { type: "tick" }
  | { type: "loaded"; key: string; src: string }
  | { type: "failed"; key: string; src: string }
  | { type: "online" }
);

export function createSlideshowState(seed = 1): SlideshowState {
  return {
    photos: new Map(),
    hasFullList: false,
    syncingUntil: 0,
    fresh: [],
    played: new Set(),
    current: null,
    shownAt: 0,
    due: false,
    overdue: false,
    slots: { fresh: null, shuffle: null, rescue: null },
    pool: [],
    failures: new Map(),
    failureStreak: 0,
    pausedUntil: 0,
    seed,
  };
}

export function reduceSlideshow(
  state: SlideshowState,
  action: SlideshowAction,
): SlideshowState {
  return settle(applyAction(state, action), action.now);
}

function applyAction(
  state: SlideshowState,
  action: SlideshowAction,
): SlideshowState {
  switch (action.type) {
    case "list":
      return receiveList(state, action.photos, action.completeness, action.now);
    case "added":
      return addPhoto(state, action.photo, action.fromSync, action.now);
    case "tick":
      return tick(state, action.now);
    case "loaded":
      return markLoaded(state, action);
    case "failed":
      return markFailed(state, action, action.now);
    case "online":
      return { ...state, failures: new Map(), failureStreak: 0, pausedUntil: 0 };
  }
}

function receiveList(
  state: SlideshowState,
  list: readonly WallPhoto[],
  completeness: ListCompleteness,
  now: number,
): SlideshowState {
  const complete = completeness === "complete" || completeness === "cleared";
  const base: SlideshowState = {
    ...state,
    hasFullList: state.hasFullList || complete,
    syncingUntil:
      complete
        ? 0
        : completeness === "syncing"
          ? Infinity
          : now + LEGACY_SYNC_MS,
  };
  // 空清單可能只是後端剛重啟，不能讓整面牆變黑
  if (list.length === 0) {
    return completeness === "cleared" ? removeMissing(base, new Set()) : base;
  }

  const newest = Math.max(
    ...Array.from(state.photos.values(), (photo) => photo.uploadedAt),
  );
  const unseen = list.filter((photo) => !state.photos.has(photo.key));
  const merged = mergePhotos(base, list);
  // 斷線期間上傳的照片也要優先播；手上的清單不完整時分不出新舊，就不排
  const missed =
    complete && state.hasFullList && state.photos.size > 0
      ? unseen
          .filter((photo) => photo.uploadedAt > newest)
          .sort((a, b) => a.uploadedAt - b.uploadedAt)
          .map((photo) => photo.key)
      : [];
  const next = { ...merged, fresh: [...merged.fresh, ...missed] };
  return complete
    ? removeMissing(next, new Set(list.map((photo) => photo.key)))
    : next;
}

function mergePhotos(
  state: SlideshowState,
  incoming: readonly WallPhoto[],
): SlideshowState {
  const photos = new Map(state.photos);
  const failures = new Map(state.failures);
  for (const photo of incoming) {
    const known = photos.get(photo.key);
    // 縮圖網址會過期，拿到新的就可以立刻再試
    if (known && known.src !== photo.src) failures.delete(photo.key);
    // 舊版後端重啟後會把時間重設成現在，保留最早的才不會讓序號亂跳
    photos.set(photo.key, {
      ...photo,
      uploadedAt: Math.min(photo.uploadedAt, known?.uploadedAt ?? Infinity),
    });
  }
  return { ...state, photos, failures };
}

function addPhoto(
  state: SlideshowState,
  photo: WallPhoto,
  fromSync: boolean,
  now: number,
): SlideshowState {
  const isKnown = state.photos.has(photo.key);
  const next = mergePhotos(state, [photo]);
  const isOldPhoto = fromSync && now < state.syncingUntil;
  if (isKnown || isOldPhoto) return next;
  return { ...next, fresh: [...next.fresh, photo.key] };
}

function removeMissing(
  state: SlideshowState,
  keep: ReadonlySet<string>,
): SlideshowState {
  const gone = [...state.photos.keys()].filter((key) => !keep.has(key));
  if (gone.length === 0) return state;

  const isKept = (item: { key: string }) => keep.has(item.key);
  const keepSlot = (slot: Slot | null) => (slot && isKept(slot) ? slot : null);
  return {
    ...state,
    photos: new Map([...state.photos].filter(([key]) => keep.has(key))),
    fresh: state.fresh.filter((key) => keep.has(key)),
    played: new Set([...state.played].filter((key) => keep.has(key))),
    failures: new Map([...state.failures].filter(([key]) => keep.has(key))),
    pool: state.pool.filter(isKept),
    slots: {
      fresh: keepSlot(state.slots.fresh),
      shuffle: keepSlot(state.slots.shuffle),
      rescue: keepSlot(state.slots.rescue),
    },
    // 主辦人刪掉的照片要馬上離開畫面，不等下一張載好
    current: state.current && isKept(state.current) ? state.current : null,
  };
}

function tick(state: SlideshowState, now: number): SlideshowState {
  if (!state.current || now - state.shownAt < SLIDE_MS) return state;
  return { ...state, due: true, overdue: state.due };
}

const isLoadingSlot = (
  slot: Slot | null,
  { key, src }: Shown,
): slot is Slot => slot?.key === key && slot.src === src && !slot.ready;

function markLoaded(state: SlideshowState, loaded: Shown): SlideshowState {
  const names = SLOT_ORDER.filter((name) =>
    isLoadingSlot(state.slots[name], loaded),
  );
  if (names.length === 0) return state;

  const slots = { ...state.slots };
  for (const name of names) slots[name] = { ...slots[name]!, ready: true };
  // 頂替用的照片來自記憶體，載得到不代表網路恢復了
  if (names.every((name) => name === "rescue")) return { ...state, slots };

  const failures = new Map(state.failures);
  failures.delete(loaded.key);
  return { ...state, slots, failures, failureStreak: 0, pausedUntil: 0 };
}

function markFailed(
  state: SlideshowState,
  failed: Shown,
  now: number,
): SlideshowState {
  const names = SLOT_ORDER.filter((name) =>
    isLoadingSlot(state.slots[name], failed),
  );
  return names.reduce(
    (next, name) => failSlot(next, name, now),
    state,
  );
}

function failSlot(
  state: SlideshowState,
  name: SlotName,
  now: number,
): SlideshowState {
  const slot = state.slots[name]!;
  const cleared = { ...state, slots: { ...state.slots, [name]: null } };

  if (name === "rescue") {
    return { ...cleared, pool: state.pool.filter(({ key }) => key !== slot.key) };
  }

  const fallbackSrc = state.photos.get(slot.key)?.fallbackSrc;
  if (!slot.triedFallback && fallbackSrc && fallbackSrc !== slot.src) {
    const retry = { ...slot, src: fallbackSrc, triedFallback: true };
    return { ...state, slots: { ...state.slots, [name]: retry } };
  }

  const count = (state.failures.get(slot.key)?.count ?? 0) + 1;
  const cooldown = Math.min(
    MAX_COOLDOWN_MS,
    FAILURE_COOLDOWN_MS * 2 ** (count - 1),
  );
  const failureStreak = state.failureStreak + 1;
  return {
    ...cleared,
    failures: new Map(state.failures).set(slot.key, {
      count,
      retryAt: now + cooldown,
    }),
    fresh:
      count >= FRESH_ATTEMPTS
        ? state.fresh.filter((key) => key !== slot.key)
        : state.fresh,
    failureStreak,
    // 連續失敗多半是網路斷了，別把幾百張照片一口氣全試一遍
    pausedUntil:
      failureStreak >= 3
        ? now + Math.min(MAX_PAUSE_MS, 1000 * 2 ** (failureStreak - 1))
        : state.pausedUntil,
  };
}

/** 每個動作之後都跑一次：能換就換下一張，再把空的預載位置補上 */
function settle(state: SlideshowState, now: number): SlideshowState {
  return fillRescueSlot(fillShuffleSlot(fillFreshSlot(advance(state, now), now), now));
}

function advance(state: SlideshowState, now: number): SlideshowState {
  if (state.current && !state.due) return state;
  const name = SLOT_ORDER.find((slotName) => state.slots[slotName]?.ready);
  if (!name) return state;

  const { key, src } = state.slots[name]!;
  const unlessShown = (slot: Slot | null) => (slot?.key === key ? null : slot);
  return {
    ...state,
    current: { key, src },
    shownAt: now,
    due: false,
    overdue: false,
    played: new Set(state.played).add(key),
    fresh: state.fresh.filter((freshKey) => freshKey !== key),
    pool: [...state.pool.filter((item) => item.key !== key), { key, src }].slice(
      -POOL_SIZE,
    ),
    slots: {
      fresh: unlessShown(state.slots.fresh),
      shuffle: unlessShown(state.slots.shuffle),
      rescue: null,
    },
  };
}

const isCoolingDown = (state: SlideshowState, key: string, now: number) =>
  (state.failures.get(key)?.retryAt ?? 0) > now;

function openSlot(state: SlideshowState, name: SlotName, item: Shown) {
  const slot: Slot = {
    key: item.key,
    src: item.src,
    triedFallback: false,
    ready: false,
  };
  return { ...state, slots: { ...state.slots, [name]: slot } };
}

/** 一次只預載最前面那張，一口氣上傳 50 張也不會塞爆網路 */
function fillFreshSlot(state: SlideshowState, now: number): SlideshowState {
  if (state.slots.fresh || now < state.pausedUntil) return state;
  const key = state.fresh.find((item) => !isCoolingDown(state, item, now));
  const photo = key === undefined ? undefined : state.photos.get(key);
  return photo ? openSlot(state, "fresh", photo) : state;
}

function fillShuffleSlot(state: SlideshowState, now: number): SlideshowState {
  if (state.slots.shuffle || now < state.pausedUntil) return state;

  const waiting = new Set(state.fresh);
  const candidates = [...state.photos.values()].filter(
    ({ key }) =>
      key !== state.current?.key &&
      !waiting.has(key) &&
      !isCoolingDown(state, key, now),
  );
  if (candidates.length === 0) return state;

  const unplayed = candidates.filter(({ key }) => !state.played.has(key));
  const isNewRound = unplayed.length === 0;
  const { value, seed } = nextRandom(state.seed);
  const choices = isNewRound ? candidates : unplayed;
  const pick = choices[Math.floor(value * choices.length)];
  const played = isNewRound
    ? new Set(state.current ? [state.current.key] : [])
    : state.played;
  return openSlot({ ...state, seed, played }, "shuffle", pick);
}

function fillRescueSlot(state: SlideshowState): SlideshowState {
  const { fresh, shuffle, rescue } = state.slots;
  if (rescue || fresh?.ready || shuffle?.ready) return state;
  const isWaiting = state.due || !state.current;
  const hasNothingLoading = !fresh && !shuffle;
  const isStuck =
    !state.current ||
    state.overdue ||
    state.failureStreak >= 2 ||
    hasNothingLoading;
  if (!isWaiting || !isStuck) return state;

  const oldest = state.pool.find(({ key }) => key !== state.current?.key);
  return oldest ? openSlot(state, "rescue", oldest) : state;
}

/** mulberry32：亂數狀態放在 state 裡，reducer 才能保持純函式 */
function nextRandom(seed: number): { value: number; seed: number } {
  const next = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(next ^ (next >>> 15), 1 | next);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, seed: next };
}

/** 目前該顯示的照片；還沒有任何一張載好時是 null */
export type SlideshowView = { id: string; src: string } | null;

export interface ImageLoader {
  /** 載入並 decode 完成才 resolve；signal 中止時不必再理會結果 */
  load(src: string, signal: AbortSignal): Promise<void>;
  /** 只需要繼續留著這些圖片，其他的可以釋放 */
  retain(srcs: ReadonlySet<string>): void;
}

export interface SlideshowOptions {
  loader: ImageLoader;
  now?: () => number;
  seed?: number;
}

export class Slideshow {
  private state: SlideshowState;
  private view: SlideshowView = null;
  private isRunning = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private deadline = 0;
  private readonly loads = new Map<string, () => void>();
  private readonly listeners = new Set<() => void>();
  private readonly loader: ImageLoader;
  private readonly now: () => number;

  constructor({
    loader,
    // 投影機的系統時間可能被校時往回撥，不能用 Date.now()
    now = () => performance.now(),
    seed = Date.now(),
  }: SlideshowOptions) {
    this.loader = loader;
    this.now = now;
    this.state = createSlideshowState(seed);
  }

  start(): void {
    this.isRunning = true;
    this.schedule(true);
    this.syncLoads();
  }

  stop(): void {
    this.isRunning = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const cancel of this.loads.values()) cancel();
    this.loads.clear();
  }

  receiveList(photos: readonly WallPhoto[], completeness: ListCompleteness) {
    this.dispatch({ type: "list", photos, completeness, now: this.now() });
  }

  addPhoto(photo: WallPhoto, fromSync: boolean) {
    this.dispatch({ type: "added", photo, fromSync, now: this.now() });
  }

  /** 網路恢復：不必等失敗的冷卻時間 */
  retryNow() {
    this.dispatch({ type: "online", now: this.now() });
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getView = (): SlideshowView => this.view;

  getState(): SlideshowState {
    return this.state;
  }

  private dispatch(action: SlideshowAction, isTick = false): void {
    this.state = reduceSlideshow(this.state, action);
    this.updateView();
    if (!this.isRunning) return;
    this.schedule(isTick);
    this.syncLoads();
  }

  private updateView(): void {
    const { current } = this.state;
    if (current?.key === this.view?.id && current?.src === this.view?.src) {
      return;
    }
    this.view = current && { id: current.key, src: current.src };
    for (const listener of this.listeners) listener();
  }

  /** 計時只看目前這張什麼時候換上去，收到再多新照片都不會重新起算 */
  private schedule(isTick: boolean): void {
    const { current, due, shownAt } = this.state;
    const isShowing = current !== null && !due;
    const deadline = isShowing
      ? shownAt + SLIDE_MS
      : isTick || !this.timer
        ? this.now() + SLIDE_MS
        : this.deadline;
    if (this.timer && !isTick && deadline === this.deadline) return;

    if (this.timer) clearTimeout(this.timer);
    this.deadline = deadline;
    this.timer = setTimeout(
      () => {
        this.timer = null;
        this.dispatch({ type: "tick", now: this.now() }, true);
      },
      Math.max(0, deadline - this.now()),
    );
  }

  private syncLoads(): void {
    const slots = SLOT_ORDER.map((name) => this.state.slots[name]).filter(
      (slot) => slot !== null,
    );
    const wanted = new Map(
      slots.filter((slot) => !slot.ready).map((slot) => [slot.src, slot.key]),
    );

    for (const [src, cancel] of this.loads) {
      if (wanted.has(src)) continue;
      cancel();
      this.loads.delete(src);
    }
    this.loader.retain(
      new Set(
        [...slots, ...this.state.pool, this.state.current]
          .filter((item) => item !== null)
          .map((item) => item.src),
      ),
    );
    for (const [src, key] of wanted) {
      if (!this.loads.has(src)) this.startLoad(key, src);
    }
  }

  /** 要有逾時：現場網路常常是連得上但不回應，沒有逾時就會永遠卡在同一張 */
  private startLoad(key: string, src: string): void {
    const controller = new AbortController();
    const finish = (type: "loaded" | "failed") => {
      if (controller.signal.aborted) return;
      cancel();
      this.loads.delete(src);
      this.dispatch({ type, key, src, now: this.now() });
    };
    const timeout = setTimeout(() => finish("failed"), LOAD_TIMEOUT_MS);
    const cancel = () => {
      clearTimeout(timeout);
      controller.abort();
    };
    this.loads.set(src, cancel);
    this.loader.load(src, controller.signal).then(
      () => finish("loaded"),
      () => finish("failed"),
    );
  }
}
