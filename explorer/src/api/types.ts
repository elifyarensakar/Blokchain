export interface TxInput {
  txid: string;
  vout: number;
  signature: string;
  public_key: string;
}

export interface TxOutput {
  amount: number;
  address: string;
}

export interface Transaction {
  txid: string;
  inputs: TxInput[];
  outputs: TxOutput[];
}

export interface Block {
  height: number;
  hash: string;
  prev_hash: string;
  merkle_root: string;
  timestamp: number;
  difficulty: number;
  nonce: number;
  txs: Transaction[];
}

export interface ChainResponse {
  height: number;
  difficulty: number;
  blocks: Block[];
}

export interface TxStatusResponse {
  tx: Transaction;
  status: "confirmed" | "pending";
  block_height: number | null;
}

export interface UtxoItem {
  txid: string;
  vout: number;
  amount: number;
}

export interface AddressUtxosResponse {
  address: string;
  balance: number;
  utxos: UtxoItem[];
}

export interface MempoolResponse {
  count: number;
  txs: Transaction[];
}

export interface MerkleProofStep {
  hash: string;
  position: "left" | "right";
}

export interface MerkleProof {
  txid: string;
  merkle_root: string;
  proof: MerkleProofStep[];
}

export interface VerifyProofResponse {
  valid: boolean;
}

export interface PeersResponse {
  peers: string[];
}

export interface LocalWallet {
  name: string;
  address: string;
  public_key: string;
  private_key: string;
}

export interface SignTxPayload {
  inputs: { txid: string; vout: number }[];
  outputs: { amount: number; address: string }[];
  private_key: string;
}