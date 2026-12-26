/** The keys of the shortcuts, wherever one is named: the dialog, tooltips, prompts. */
export const keys = {
  /** Key caps; `modApple` and `modOther` are the Cmd / Ctrl modifier by platform. */
  caps: {
    modApple: "⌘",
    modOther: "Ctrl",
    esc: "Esc",
    enter: "Enter",
    space: "Space",
    left: "←",
    right: "→",
    up: "↑",
    down: "↓",
    updown: "↑ ↓",
    arrows: "← ↑ ↓ →",
    home: "Home",
    end: "End",
    scroll: "Scroll",
  },
  /** Spoken names for key caps that are symbols or not a single character. */
  names: {
    modApple: "Command",
    modOther: "Control",
    left: "Left arrow",
    right: "Right arrow",
    up: "Up arrow",
    down: "Down arrow",
    updown: "Up and down arrows",
    arrows: "Arrow keys",
    scroll: "Mouse wheel",
  },
} as const;
