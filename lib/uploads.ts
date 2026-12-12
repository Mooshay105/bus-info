import "server-only";
import { UTApi } from "uploadthing/server";

/**
 * Deletes files from UploadThing. Logs and swallows errors so a failed delete never blocks a review.
 * @param keys UploadThing file keys to delete.
 * @returns True when UploadThing reported the files deleted.
 */
export async function deleteUploads(keys: string[]): Promise<boolean> {
  if (keys.length === 0 || !process.env.UPLOADTHING_TOKEN) return false;
  try {
    const { success } = await new UTApi().deleteFiles(keys);
    if (!success) console.error("UploadThing delete failed for", keys.join(", "));
    return success;
  } catch (error) {
    console.error("UploadThing delete failed:", error instanceof Error ? error.message : error);
    return false;
  }
}
