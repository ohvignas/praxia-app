export function createSingleFlight<T>(work: () => Promise<T>) {
  let running: Promise<T> | null = null;

  return {
    run(): Promise<T> {
      if (running === null) {
        running = work().finally(() => {
          running = null;
        });
      }
      return running;
    },
  };
}
