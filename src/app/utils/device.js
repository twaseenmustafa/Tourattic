// The few places where phones really differ.
const ua = () => (typeof navigator === "undefined" ? "" : navigator.userAgent);
// An iPad says it is a Mac, but a Mac has no touch screen.
export const isApplePhone = () => /iPhone|iPad|iPod/.test(ua()) || (/Macintosh/.test(ua()) && navigator.maxTouchPoints > 1);
export const isMobile = () => isApplePhone() || /Android/i.test(ua());
// Links tapped inside Messenger, Instagram and the like open in a small browser of their own. Google refuses to sign in there.
export const isInApp = () => /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|BytedanceWebview|LinkedInApp|Pinterest|Twitter|; wv\)/.test(ua());
// The share box of an iPhone has "Save Image", which puts it in Photos. A normal download would go to Files.
export const savesByShare = () => isApplePhone() && Boolean(navigator.canShare?.({ files: [new File([""], "a.jpg", { type: "image/jpeg" })] }));
