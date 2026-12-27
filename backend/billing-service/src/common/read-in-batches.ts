const BATCH_SIZE = 500;

/** Reads a table by id, without holding it in memory. */
export async function* readInBatches<T extends { id: number }>(
  findAfter: (id: number, take: number) => Promise<T[]>,
): AsyncGenerator<T> {
  let lastId = 0;

  for (;;) {
    const rows = await findAfter(lastId, BATCH_SIZE);
    yield* rows;

    if (rows.length < BATCH_SIZE) {
      return;
    }

    lastId = rows[rows.length - 1].id;
  }
}
