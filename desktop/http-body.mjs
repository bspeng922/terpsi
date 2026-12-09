export async function readHttpBody(response, limit, tooLarge) {
  if (!response.body) return Buffer.alloc(0);
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body.cancel();
    throw new Error(tooLarge);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.byteLength;
    if (total > limit) throw new Error(tooLarge);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}
