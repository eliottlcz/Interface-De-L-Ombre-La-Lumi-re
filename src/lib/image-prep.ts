/**
 * Prépare une photo avant l'envoi : les photos de la photothèque Apple (HEIC, 3 à 12 Mo) sont converties en JPEG et réduites (2560 px max)
 * pour rester sous la limite d'envoi de l'hébergeur. Si le navigateur ne sait pas la décoder, le fichier est envoyé tel quel.
 */
export async function prepareImage(file: File): Promise<File> {
  const isImage = file.type.startsWith("image/") && !/gif|svg/.test(file.type);
  const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  if (!isImage && !heic) return file;
  if (!heic && file.size <= 3 * 1024 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.88));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch { return file; }
}
