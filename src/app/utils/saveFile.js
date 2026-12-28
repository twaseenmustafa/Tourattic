// Saving and sharing the file itself. m: a photo or video of an album, with its trip code.
const fileUrl = (m) => `/api/t/${m.code}/media/${m.id}?dl=1`;

export async function getFile(m) {
  // The address without ?dl=1 is the one the big photo used, so it usually comes from the browser's own store at once.
  const r = await fetch(`/api/t/${m.code}/media/${m.id}`);
  if (!r.ok) throw new Error("The file did not arrive.");
  return new File([await r.blob()], m.name, { type: m.mime });
}

export function download(m) {
  const a = Object.assign(document.createElement("a"), { href: fileUrl(m), download: m.name });
  document.body.append(a);
  a.click();
  a.remove();
}

// Opens the phone's share box. → "sent", "closed", "again" (the phone wants a new tap, as getting the file took too long) or "no".
export async function shareFiles(files) {
  try {
    await navigator.share({ files });
    return "sent";
  } catch (err) {
    return { AbortError: "closed", NotAllowedError: "again" }[err.name] || "no";
  }
}
