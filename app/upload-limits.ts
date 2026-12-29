export const photoBytes = 3 * 1024 * 1024;
// Allow a bounded overhead for multipart form fields and boundaries.
export const photoRequestBytes = photoBytes + 16384;
