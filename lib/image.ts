// 上传前在手机上把截图压成 JPEG（M5 第 4 小步，只在浏览器里用）。
// 为什么压：iPhone 截图是 PNG，一张 1–3MB，好几张一起传会超过 Vercel 一个请求 4.5MB 的上限；压成 JPEG 一张几百 KB。
// 顺带的好处：重新画一遍再导出，照片里的拍摄时间、地点这类附带信息就没了。
// 压完读得准不准：npm run eval:statements -- --jpeg（同样的质量压假截图再读一遍）。

export const JPEG_QUALITY = 0.85;
// 最长边超过这个才缩小；常见 iPhone 截图 1179×2556，原样保留，字不会糊
const MAX_SIDE = 2600;

export async function toJpeg(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  ctx.fillStyle = "#fff"; // 透明的地方填白，JPEG 没有透明
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("toBlob"))),
      "image/jpeg",
      JPEG_QUALITY,
    ),
  );
}
