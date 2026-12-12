const mediaExtension = /\.(mov|mp4|webm|m4v|mp3|wav|m4a|png|jpe?g|webp|gif|heic|avif)$/i;

export function isMedia(file: File) {
  return /^(video|audio|image)\//.test(file.type) || mediaExtension.test(file.name);
}

export function fileKey(file: File) {
  return JSON.stringify([file.name, file.size, file.lastModified]);
}
