const base = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" };
const mk = (children) => function Icon({ size = 18 }) { return <svg {...base} width={size} height={size}>{children}</svg>; };

export const IcChat = mk(<><circle cx="11" cy="11" r="7" /><path d="M16 16l4 4" /></>);
export const IcMarkets = mk(<><path d="M3 17l5-6 4 3 8-9" /><path d="M14 5h6v6" /></>);
export const IcForge = mk(<><path d="M8 7l-5 5 5 5" /><path d="M16 7l5 5-5 5" /></>);
export const IcComputer = mk(<><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>);
export const IcInbox = mk(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>);
export const IcBolt = mk(<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />);
export const IcSetup = mk(<><path d="M5 21v-7M5 10V3M12 21v-9M12 8V3M19 21v-5M19 12V3" /><path d="M2 14h6M9 8h6M16 16h6" /></>);
export const IcPlus = mk(<path d="M12 5v14M5 12h14" />);
export const IcEdit = mk(<><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></>);
export const IcSearch = mk(<><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>);
export const IcHeadset = mk(<><path d="M4 14v-2a8 8 0 0116 0v2" /><rect x="3" y="14" width="4" height="6" rx="1.5" /><rect x="17" y="14" width="4" height="6" rx="1.5" /></>);
export const IcMic = mk(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0014 0M12 18v3" /></>);
export const IcUp = mk(<><path d="M12 19V5" /><path d="M5 12l7-7 7 7" /></>);
export const IcCrown = mk(<path d="M3 8l4 4 5-7 5 7 4-4-2 11H5L3 8z" />);
export const IcChevron = mk(<path d="M6 9l6 6 6-6" />);
