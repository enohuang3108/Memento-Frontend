/**
 * 主辦人的鑰匙：建立活動時由後端發給，存在這台瀏覽器。
 * 換裝置時，回首頁重貼同一個 Drive 資料夾就會再拿到同一把。
 */

const key = (activityId: string) => `memento:host:${activityId}`;

// Safari 無痕模式或停用儲存時 localStorage 會直接丟例外
export function saveHostToken(activityId: string, token: string): boolean {
  try {
    localStorage.setItem(key(activityId), token);
    return true;
  } catch {
    return false;
  }
}

export function readHostToken(activityId: string): string | null {
  try {
    return localStorage.getItem(key(activityId));
  } catch {
    return null;
  }
}
