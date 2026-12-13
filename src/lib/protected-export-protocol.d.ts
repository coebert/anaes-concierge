export interface ProtectedExportConfig {
  generation: string;
  snapshotId: string;
  destinationAppId: string;
  expectedRecords: number;
  merkleRoot: string;
  tokenHash: string;
  publicKey: string;
  expiresAt: string;
  maxBatch: number;
}
export function protectedExportReply(
  request: Request,
  options: {
    config: ProtectedExportConfig;
    decrypt: (cipher: string) => Promise<string | null>;
    now?: number;
  },
): Promise<Response>;
