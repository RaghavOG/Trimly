export type SnowflakeGeneratorOptions = {
  machineId: number; // 0..1023 (10 bits)
  epochMs?: number; // defaults to 1609459200000 (2021-01-01)
};

// Standard-ish Snowflake layout:
// 41 bits timestamp (ms), 10 bits machine id, 12 bits sequence.
const TIMESTAMP_BITS = 41n;
const MACHINE_ID_BITS = 10n;
const SEQUENCE_BITS = 12n;

const MAX_MACHINE_ID = (1n << MACHINE_ID_BITS) - 1n;
const MAX_SEQUENCE = (1n << SEQUENCE_BITS) - 1n;

const DEFAULT_EPOCH_MS = 1609459200000;

function nowMs() {
  return Date.now();
}

export function createSnowflakeGenerator(opts: SnowflakeGeneratorOptions) {
  const epochMs = opts.epochMs ?? DEFAULT_EPOCH_MS;
  if (!Number.isInteger(opts.machineId)) {
    throw new Error(`machineId must be an integer (0..1023): ${opts.machineId}`);
  }
  const machineIdBig = BigInt(opts.machineId);
  if (machineIdBig < 0n || machineIdBig > MAX_MACHINE_ID) {
    throw new Error(`machineId out of range (0..1023): ${opts.machineId}`);
  }

  let lastTs = -1n;
  let sequence = 0n;

  return {
    nextId(): bigint {
      let ts = BigInt(nowMs());
      if (ts < BigInt(epochMs)) {
        throw new Error('System clock moved backwards before epoch');
      }
      if (ts < lastTs) {
        throw new Error(
          `System clock moved backwards (${lastTs - ts}ms); refusing to generate duplicate Snowflake ID`,
        );
      }

      if (lastTs === ts) {
        sequence = (sequence + 1n) & MAX_SEQUENCE;
        if (sequence === 0n) {
          // Sequence overflow within the same ms: wait until next ms.
          while (BigInt(nowMs()) <= ts) {
            // spin until clock advances
          }
          ts = BigInt(nowMs());
        }
      } else {
        sequence = 0n;
      }

      lastTs = ts;

      const timestampPart = ts - BigInt(epochMs);
      if (timestampPart >= 1n << TIMESTAMP_BITS) {
        throw new Error('Timestamp exceeded Snowflake bit capacity');
      }

      return (
        (timestampPart << (MACHINE_ID_BITS + SEQUENCE_BITS)) |
        (machineIdBig << SEQUENCE_BITS) |
        sequence
      );
    },
  };
}
