/** Tries a download up to 6 times: some connections lose one now and then. */
export async function again<T>(get: () => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await get();
    } catch (e) {
      if (n >= 6) throw e;
      await new Promise((r) => setTimeout(r, 300 * n));
    }
  }
}
