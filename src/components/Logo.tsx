import Link from "next/link";

/** pinned：捲動時留在左上角。內容比一個畫面長的頁面不要釘住，會蓋到內文 */
export function Logo({ pinned = true }: { pinned?: boolean }) {
  return (
    <div className={`${pinned ? "fixed" : "absolute"} top-6 left-6 z-50`}>
      <Link
        href="/"
        className="flex items-center gap-2 hover:opacity-80 transition-opacity"
      >
        <img src="/favicon.webp" alt="Memento" className="w-6 h-6" />
        <span className="hidden md:block text-2xl font-heading font-bold text-text-main tracking-tight">
          Memento
        </span>
      </Link>
    </div>
  );
}
