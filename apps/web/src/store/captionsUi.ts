import { create } from "zustand";

/** Which subtitle line is selected (highlighted in the panel and on the timeline). */
export const useCaptionsUi = create<{ selected: string | null; select: (id: string | null) => void }>((set) => ({
  selected: null,
  select: (selected) => set({ selected }),
}));
