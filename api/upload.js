// Issues short-lived tokens so the browser can upload photos, video notes and
// voice notes straight to Vercel Blob (bypassing the 4.5 MB function body limit).
import { handleUpload } from '@vercel/blob/client';

const MAX_BYTES = 200 * 1024 * 1024;

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const result = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^media\/[\w.-]{1,120}$/.test(pathname)) throw new Error('Invalid path');
        return {
          allowedContentTypes: ['image/*', 'video/*', 'audio/*'],
          maximumSizeInBytes: MAX_BYTES,
          addRandomSuffix: true,
        };
      },
      onUploadCompleted: async () => {},
    });
    return res.status(200).json(result);
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Upload refused' });
  }
}
