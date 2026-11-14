import type {
  ApplyReceipt,
  DesignDocument,
  Operation,
} from "@outdeck/design-model";
export type DesignState = {
  document: DesignDocument;
  canUndo: boolean;
  canRedo: boolean;
  receipt?: ApplyReceipt;
  replayed?: boolean;
};
export type DesignDispatch = (
  operations: Operation[],
  summary: string,
) => Promise<void>;
export type PendingReference = { name: string; data_url: string };
export type AgentStart = { requestId: string; designId: string; message: string; references: PendingReference[] };
export const rgb = (
  hex: string,
  alpha = 1,
): [number, number, number, number] => {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
    alpha,
  ];
};
export function colorHex(color?: number[]): string {
  return (
    "#" +
    (color ?? [0.16, 0.19, 0.16])
      .slice(0, 3)
      .map((n) =>
        Math.round(n * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
export const uid = (prefix: string) => `${prefix}-${crypto.randomUUID()}`;
