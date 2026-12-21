import { useCallback, useEffect, useState } from "react";
import {
  Blocks,
  ShieldCheck,
  Wallet,
  Network,
  ShieldAlert,
  RotateCcw,
  RefreshCw,
  Plug,
} from "lucide-react";
import { api, DEFAULT_NODE_URL } from "./api/client";
import type { LocalWallet } from "./api/types";
import { WalletsTransfer } from "./components/WalletsTransfer";
import { Dashboard } from "./components/Dashboard";
import { MerkleProof } from "./components/MerkleProof";
import { Peers } from "./components/Peers";
import { AttackLab } from "./components/AttackLab";

type Tab = "wallets" | "dashboard" | "merkle" | "peers" | "attack";

const WALLETS_STORAGE_KEY = "minichain_local_wallets";

const normalizeNodeUrl = (raw: string) => raw.trim().replace(/\/+$/, "");

export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>("wallets");
  const [nodeUrlInput, setNodeUrlInput] = useState<string>(DEFAULT_NODE_URL);
  const [nodeUrl, setNodeUrl] = useState<string>(DEFAULT_NODE_URL);
  const [refreshKey, setRefreshKey] = useState<number>(0);
  const [resetting, setResetting] = useState(false);

  const [nodeStatus, setNodeStatus] = useState<"checking" | "online" | "offline">(
    "checking"
  );
  const [nodeHeight, setNodeHeight] = useState<number | null>(null);

  const [wallets, setWallets] = useState<LocalWallet[]>(() => {
    try {
      const saved = localStorage.getItem(WALLETS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    localStorage.setItem(WALLETS_STORAGE_KEY, JSON.stringify(wallets));
  }, [wallets]);

  const checkNodeHealth = useCallback(async (url: string) => {
    setNodeStatus("checking");
    try {
      const chainRes = await api.getChain(url);
      const raw = chainRes as unknown as Record<string, unknown>;
      const blocks = Array.isArray(raw)
        ? raw
        : Array.isArray(raw.chain)
          ? raw.chain
          : Array.isArray(raw.blocks)
            ? raw.blocks
            : null;
      const height =
        typeof raw.height === "number"
          ? raw.height
          : blocks
            ? Math.max(0, blocks.length - 1)
            : null;
      setNodeHeight(height);
      setNodeStatus("online");
    } catch {
      setNodeHeight(null);
      setNodeStatus("offline");
    }
  }, []);

  useEffect(() => {
    checkNodeHealth(nodeUrl);
  }, [nodeUrl, refreshKey, checkNodeHealth]);

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeNodeUrl(nodeUrlInput);
    if (!clean) return;
    setNodeUrlInput(clean);
    if (clean === nodeUrl) {
      setRefreshKey((k) => k + 1);
    } else {
      setNodeUrl(clean);
    }
  };

  const handleRefreshAll = () => {
    setRefreshKey((k) => k + 1);
  };

  const handleAddWallet = (wallet: LocalWallet) => {
    setWallets((prev) => [...prev, wallet]);
  };

  const handleRemoveWallet = (address: string) => {
    setWallets((prev) => prev.filter((w) => w.address !== address));
  };

  const handleResetChain = async () => {
    if (!confirm(`${nodeUrl} düğümündeki zincir ve mempool sıfırlansın mı?`)) {
      return;
    }
    setResetting(true);
    try {
      await api.resetChain(nodeUrl);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Sıfırlama başarısız");
    } finally {
      setResetting(false);
    }
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    {
      id: "wallets",
      label: "Cüzdanlar & Transfer",
      icon: <Wallet className="h-4 w-4" />,
    },
    {
      id: "dashboard",
      label: "Madenci & Bloklar",
      icon: <Blocks className="h-4 w-4" />,
    },
    {
      id: "merkle",
      label: "Merkle Kanıtı (SPV)",
      icon: <ShieldCheck className="h-4 w-4" />,
    },
    { id: "peers", label: "P2P Ağ", icon: <Network className="h-4 w-4" /> },
    {
      id: "attack",
      label: "Saldırı Lab",
      icon: <ShieldAlert className="h-4 w-4" />,
    },
  ];

  const componentKey = `${nodeUrl}-${refreshKey}`;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
              <Blocks className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">
                mini-chain Explorer
              </h1>
              <p className="text-xs text-slate-400">
                UTXO • PoW • ECDSA • SPV Merkle • P2P
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                nodeStatus === "online"
                  ? "bg-emerald-500/15 text-emerald-300"
                  : nodeStatus === "offline"
                    ? "bg-red-500/15 text-red-300"
                    : "bg-slate-800 text-slate-400"
              }`}
            >
              {nodeStatus === "online"
                ? `Bağlı${nodeHeight !== null ? ` • #${nodeHeight}` : ""}`
                : nodeStatus === "offline"
                  ? "Erişilemiyor"
                  : "Kontrol..."}
            </span>

            <form onSubmit={handleConnect} className="flex items-center gap-1.5">
              <input
                type="text"
                value={nodeUrlInput}
                onChange={(e) => setNodeUrlInput(e.target.value)}
                placeholder="http://127.0.0.1:8000"
                className="w-48 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-emerald-400 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/30"
              >
                <Plug className="h-3.5 w-3.5" />
                Bağlan
              </button>
            </form>

            <button
              type="button"
              onClick={handleRefreshAll}
              title="Aktif sekmeyi ve düğüm durumunu yenile"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${nodeStatus === "checking" ? "animate-spin" : ""}`}
              />
              Yenile
            </button>

            <button
              type="button"
              onClick={handleResetChain}
              disabled={resetting}
              title="Zinciri Genesis bloğuna sıfırla"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-300 hover:border-red-500/50 hover:text-red-300 disabled:opacity-50"
            >
              <RotateCcw
                className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`}
              />
              Sıfırla
            </button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition ${
                activeTab === tab.id
                  ? "border-emerald-400 text-emerald-400"
                  : "border-transparent text-slate-400 hover:text-slate-200"
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {activeTab === "wallets" && (
          <WalletsTransfer
            key={componentKey}
            nodeUrl={nodeUrl}
            wallets={wallets}
            onAddWallet={handleAddWallet}
            onRemoveWallet={handleRemoveWallet}
            onGoToMiner={() => setActiveTab("dashboard")}
          />
        )}
        {activeTab === "dashboard" && (
          <Dashboard key={componentKey} nodeUrl={nodeUrl} />
        )}
        {activeTab === "merkle" && (
          <MerkleProof key={componentKey} nodeUrl={nodeUrl} />
        )}
        {activeTab === "peers" && (
          <Peers key={componentKey} nodeUrl={nodeUrl} />
        )}
        {activeTab === "attack" && (
          <AttackLab key={componentKey} nodeUrl={nodeUrl} wallets={wallets} />
        )}
      </main>
    </div>
  );
}