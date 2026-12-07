import { create } from "zustand";

// Which thread the "Move to folder" dialog is open for. The three-dot menu and
// the context menu live inside thread rows, so they open the dialog through
// this store and the dialog is rendered once, at the sidebar root.
interface ThreadMoveDialogStore {
  readonly target: { readonly threadId: string; readonly title: string } | null;
  openFor: (threadId: string, title: string) => void;
  close: () => void;
}

export const useThreadMoveDialogStore = create<ThreadMoveDialogStore>((set) => ({
  target: null,
  openFor: (threadId, title) => set({ target: { threadId, title } }),
  close: () => set({ target: null }),
}));
