/** Character face cut-outs used as the camera preview’s face cover. */
export const FACE_IMAGE_REVISION = 'face-r02';
/** In every image the head's larger side fills this share of the square, centred. */
export const FACE_IMAGE_HEAD_SHARE = 0.8;
export const faceImageUrl = (modelKey: string) =>
  `/motion/faces/${FACE_IMAGE_REVISION}/${encodeURIComponent(modelKey)}.webp`;

interface FaceImage {
  image: HTMLImageElement;
  ready: boolean;
  failed: boolean;
}

/** Loads each character's face once. A face that fails stays failed: a plain head shape covers instead. */
export class FaceImages {
  private images = new Map<string, FaceImage>();
  get(modelKey: string | null | undefined): HTMLImageElement | null {
    if (!modelKey) return null;
    let entry = this.images.get(modelKey);
    if (!entry) {
      const image = new Image();
      const created: FaceImage = { image, ready: false, failed: false };
      image.decoding = 'async';
      image.onload = () => {
        created.ready = true;
      };
      image.onerror = () => {
        created.failed = true;
      };
      image.src = faceImageUrl(modelKey);
      this.images.set(modelKey, created);
      entry = created;
    }
    return entry.ready ? entry.image : null;
  }
  failed(modelKey: string | null | undefined) {
    return !!modelKey && !!this.images.get(modelKey)?.failed;
  }
}
