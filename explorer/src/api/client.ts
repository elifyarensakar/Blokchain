import type {
  AddressUtxosResponse,
  Block,
  ChainResponse,
  MempoolResponse,
  MerkleProof,
  PeersResponse,
  Transaction,
  TxStatusResponse,
  VerifyProofResponse,
  LocalWallet,
  SignTxPayload,
} from "./types";

export const DEFAULT_NODE_URL = "http://127.0.0.1:8000";

function formatErrorDetail(detail: unknown, status: number): string {
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        if (item && typeof item === "object") {
          const obj = item as { loc?: unknown[]; msg?: string };
          const field = Array.isArray(obj.loc) ? obj.loc.join(".") : "";
          return field
            ? `${field}: ${obj.msg ?? JSON.stringify(obj)}`
            : obj.msg ?? JSON.stringify(obj);
        }
        return String(item);
      })
      .join(" | ");
  }
  if (detail && typeof detail === "object") {
    return JSON.stringify(detail);
  }
  return `HTTP ${status} hatası`;
}

async function request<T>(
  path: string,
  options?: RequestInit,
  baseUrl: string = DEFAULT_NODE_URL
): Promise<T> {
  const { headers, ...rest } = options ?? {};
  const cleanBase = baseUrl.trim().replace(/\/+$/, "");
  const res = await fetch(`${cleanBase}${path}`, {
    ...rest,
    headers: { "Content-Type": "application/json", ...headers },
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      formatErrorDetail((errBody as { detail?: unknown }).detail, res.status)
    );
  }

  return res.json() as Promise<T>;
}

export const api = {
  getChain: (nodeUrl?: string) =>
    request<ChainResponse>("/chain", undefined, nodeUrl),

  getBlock: (height: number, nodeUrl?: string) =>
    request<Block>(`/blocks/${height}`, undefined, nodeUrl),

  getTx: (txid: string, nodeUrl?: string) =>
    request<TxStatusResponse>(`/tx/${txid}`, undefined, nodeUrl),

  submitTx: (tx: Transaction, nodeUrl?: string) =>
    request<{ txid: string; status: string }>(
      "/tx",
      { method: "POST", body: JSON.stringify(tx) },
      nodeUrl
    ),

  getMempool: (nodeUrl?: string) =>
    request<MempoolResponse>("/mempool", undefined, nodeUrl),

  getAddressUtxos: (address: string, nodeUrl?: string) =>
    request<AddressUtxosResponse>(
      `/address/${address}/utxos`,
      undefined,
      nodeUrl
    ),

  mineBlock: (minerAddress: string, nodeUrl?: string) =>
    request<Block>(
      "/mine",
      { method: "POST", body: JSON.stringify({ miner_address: minerAddress }) },
      nodeUrl
    ),

  getProof: (txid: string, nodeUrl?: string) =>
    request<MerkleProof>(`/proof/${txid}`, undefined, nodeUrl),

  verifyProof: (proof: MerkleProof, nodeUrl?: string) =>
    request<VerifyProofResponse>(
      "/verify-proof",
      { method: "POST", body: JSON.stringify(proof) },
      nodeUrl
    ),

  getPeers: (nodeUrl?: string) =>
    request<PeersResponse>("/peers", undefined, nodeUrl),

  addPeer: (url: string, nodeUrl?: string) =>
    request<PeersResponse>(
      "/peers",
      { method: "POST", body: JSON.stringify({ url }) },
      nodeUrl
    ),

  createWallet: (nodeUrl?: string) =>
    request<Omit<LocalWallet, "name">>(
      "/dev/wallet",
      { method: "POST" },
      nodeUrl
    ),

  signTx: (payload: SignTxPayload, nodeUrl?: string) =>
    request<Transaction>(
      "/dev/sign",
      { method: "POST", body: JSON.stringify(payload) },
      nodeUrl
    ),

  resetChain: (nodeUrl?: string) =>
    request<{ status: string; height: number }>(
      "/dev/reset",
      { method: "POST" },
      nodeUrl
    ),
};