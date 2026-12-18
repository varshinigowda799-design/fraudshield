import { useState, useMemo, useEffect } from 'react';
import { Network, RotateCcw, AlertTriangle, User, ArrowLeftRight, Smartphone, Globe } from 'lucide-react';
import { formatCurrency } from '../../utils/formatters';

const TYPE_META = {
  customer: { label: 'Customer', color: '#3b82f6', bg: 'bg-blue-500/20 text-blue-300 border-blue-500/40', icon: User },
  transaction: { label: 'Transaction', color: '#8b5cf6', bg: 'bg-violet-500/20 text-violet-300 border-violet-500/40', icon: ArrowLeftRight },
  device: { label: 'Device', color: '#10b981', bg: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40', icon: Smartphone },
  ip: { label: 'IP Address', color: '#f59e0b', bg: 'bg-amber-500/20 text-amber-300 border-amber-500/40', icon: Globe },
};

const computeLayout = (nodes) => {
  const groups = {
    customer: nodes.filter((n) => n.type === 'customer'),
    transaction: nodes.filter((n) => n.type === 'transaction'),
    device: nodes.filter((n) => n.type === 'device'),
    ip: nodes.filter((n) => n.type === 'ip'),
  };

  const columns = [
    { key: 'customer', x: 110 },
    { key: 'transaction', x: 320 },
    { key: 'device', x: 540 },
    { key: 'ip', x: 730 },
  ];

  const width = 840;
  const maxRows = Math.max(
    groups.customer.length,
    groups.transaction.length,
    groups.device.length,
    groups.ip.length,
    1
  );
  const height = Math.max(300, maxRows * 68 + 60);
  const positions = new Map();

  for (const col of columns) {
    const list = groups[col.key];
    const count = list.length;
    if (count === 0) continue;
    const step = (height - 60) / (count + 1);
    list.forEach((node, index) => {
      positions.set(node.id, {
        x: col.x,
        y: 30 + step * (index + 1),
      });
    });
  }

  return { width, height, positions };
};

export default function FraudNetworkGraph({ networkGraph, loading = false, error = '' }) {
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [suspiciousOnly, setSuspiciousOnly] = useState(false);

  const nodes = networkGraph?.nodes || [];
  const edges = networkGraph?.edges || [];

  const filteredData = useMemo(() => {
    if (!suspiciousOnly) {
      return { nodes, edges };
    }
    const suspEdges = edges.filter((e) => e.suspicious);
    const connectedIds = new Set();
    suspEdges.forEach((e) => {
      connectedIds.add(e.source);
      connectedIds.add(e.target);
    });
    const suspNodes = nodes.filter((n) => n.suspicious || connectedIds.has(n.id));
    return { nodes: suspNodes, edges: suspEdges };
  }, [nodes, edges, suspiciousOnly]);

  useEffect(() => {
    const focalNode = nodes.find((n) => n.isFocal) || nodes[0];
    setSelectedNodeId(focalNode ? focalNode.id : null);
  }, [nodes]);

  const layout = useMemo(() => computeLayout(filteredData.nodes), [filteredData.nodes]);

  const selectedNode =
    filteredData.nodes.find((n) => n.id === selectedNodeId) ||
    nodes.find((n) => n.id === selectedNodeId) ||
    null;

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return edges.filter(
      (e) => e.source === selectedNode.id || e.target === selectedNode.id
    );
  }, [edges, selectedNode]);

  if (loading) {
    return (
      <div className="p-6 rounded-xl bg-[#070d1d] border border-slate-800 text-xs text-slate-400 animate-pulse">
        Building fraud relationship network...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
        {error}
      </div>
    );
  }

  if (nodes.length === 0) {
    return (
      <div className="p-6 rounded-xl bg-[#070d1d] border border-slate-800 text-center text-xs text-slate-400">
        No entity relationships available to visualize for this transaction.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-[11px]">
          {Object.entries(TYPE_META).map(([key, meta]) => (
            <span key={key} className="inline-flex items-center gap-1.5 text-slate-300">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: meta.color }}
              />
              {meta.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5 text-red-300">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-red-400/40" />
            Suspicious Link / Node
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSuspiciousOnly((prev) => !prev)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
              suspiciousOnly
                ? 'bg-red-500/20 text-red-200 border-red-500/40'
                : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:text-white'
            }`}
          >
            {suspiciousOnly ? 'Showing Suspicious Only' : 'Highlight Suspicious Only'}
          </button>
          <button
            type="button"
            onClick={() => {
              setSuspiciousOnly(false);
              const focalNode = nodes.find((n) => n.isFocal) || nodes[0];
              setSelectedNodeId(focalNode ? focalNode.id : null);
            }}
            className="btn-secondary py-1.5 px-2.5 text-xs"
            title="Reset Graph View"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Responsive SVG Network Canvas */}
        <div className="lg:col-span-8 rounded-xl bg-[#070d1d] border border-slate-800 p-3 overflow-x-auto">
          {filteredData.nodes.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No suspicious cross-account links detected under the current filter.
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              className="w-full min-w-[600px] h-auto max-h-[420px]"
              role="img"
              aria-label="Fraud Entity Relationship Network"
            >
              {/* Column Labels */}
              <text x="110" y="18" textAnchor="middle" fill="#64748b" fontSize="10" fontWeight="600">
                CUSTOMERS
              </text>
              <text x="320" y="18" textAnchor="middle" fill="#64748b" fontSize="10" fontWeight="600">
                TRANSACTIONS
              </text>
              <text x="540" y="18" textAnchor="middle" fill="#64748b" fontSize="10" fontWeight="600">
                DEVICES
              </text>
              <text x="730" y="18" textAnchor="middle" fill="#64748b" fontSize="10" fontWeight="600">
                IP ADDRESSES
              </text>

              {/* Edges */}
              {filteredData.edges.map((edge) => {
                const from = layout.positions.get(edge.source);
                const to = layout.positions.get(edge.target);
                if (!from || !to) return null;

                const isHighlighted =
                  selectedNode &&
                  (edge.source === selectedNode.id || edge.target === selectedNode.id);

                return (
                  <line
                    key={edge.id}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={
                      edge.suspicious
                        ? '#ef4444'
                        : isHighlighted
                        ? '#8b5cf6'
                        : '#334155'
                    }
                    strokeWidth={isHighlighted ? 2.5 : edge.suspicious ? 2 : 1.2}
                    strokeDasharray={edge.suspicious ? '5 3' : undefined}
                    strokeOpacity={isHighlighted ? 1 : 0.75}
                  />
                );
              })}

              {/* Nodes */}
              {filteredData.nodes.map((node) => {
                const pos = layout.positions.get(node.id);
                if (!pos) return null;

                const meta = TYPE_META[node.type] || TYPE_META.transaction;
                const isSelected = selectedNode?.id === node.id;
                const fillColor = node.suspicious ? '#ef4444' : meta.color;

                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => setSelectedNodeId(node.id)}
                    className="cursor-pointer"
                  >
                    {isSelected && (
                      <circle
                        r="22"
                        fill="none"
                        stroke="#a78bfa"
                        strokeWidth="2"
                        strokeDasharray="3 2"
                      />
                    )}
                    <circle
                      r={node.isFocal ? 16 : 13}
                      fill="#0b1329"
                      stroke={fillColor}
                      strokeWidth={node.isFocal || node.suspicious ? 3 : 2}
                    />
                    <circle r={node.isFocal ? 7 : 5} fill={fillColor} />
                    <text
                      y="27"
                      textAnchor="middle"
                      fill={isSelected ? '#ffffff' : '#cbd5e1'}
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {node.label.length > 18 ? `${node.label.slice(0, 16)}..` : node.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {/* Selected Node Details Panel */}
        <div className="lg:col-span-4 rounded-xl bg-[#070d1d] border border-slate-800 p-4 space-y-3 text-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Network className="h-4 w-4 text-violet-400" />
            <span>Node Inspector</span>
          </div>

          {!selectedNode ? (
            <p className="text-slate-400">
              Click any node in the graph to inspect its relationships, linked accounts, and transactions.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                    TYPE_META[selectedNode.type]?.bg || ''
                  }`}
                >
                  {TYPE_META[selectedNode.type]?.label || selectedNode.type}
                </span>
                {selectedNode.suspicious && (
                  <span className="inline-flex items-center gap-1 text-red-300 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Suspicious
                  </span>
                )}
              </div>

              <div>
                <span className="text-slate-400 block">Identifier</span>
                <span className="font-mono text-sm font-bold text-white break-all">
                  {selectedNode.label}
                </span>
              </div>

              {selectedNode.type === 'transaction' && selectedNode.meta && (
                <div className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 space-y-1">
                  <div>
                    Amount:{' '}
                    <strong className="text-white">
                      {formatCurrency(selectedNode.meta.amount)}
                    </strong>
                  </div>
                  <div>Location: {selectedNode.meta.location}</div>
                  <div>
                    Risk: {selectedNode.meta.riskLevel} ({selectedNode.meta.riskScore}) •{' '}
                    {selectedNode.meta.status}
                  </div>
                </div>
              )}

              <div>
                <span className="text-slate-400 block mb-1">
                  Related Accounts ({selectedNode.relatedAccounts?.length || 0})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(selectedNode.relatedAccounts || []).map((acc) => (
                    <span
                      key={acc}
                      className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-mono text-[11px]"
                    >
                      {acc}
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <span className="text-slate-400 block mb-1">
                  Related Transactions ({selectedNode.relatedTransactions?.length || 0})
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(selectedNode.relatedTransactions || []).map((txCode) => (
                    <span
                      key={txCode}
                      className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-200 font-mono text-[11px]"
                    >
                      {txCode}
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <span className="text-slate-400 block mb-1">
                  Direct Relationships ({connectedEdges.length})
                </span>
                <ul className="space-y-1 max-h-32 overflow-y-auto text-[11px] text-slate-300">
                  {connectedEdges.map((edge) => {
                    const peer = edge.source === selectedNode.id ? edge.target : edge.source;
                    return (
                      <li key={edge.id} className="font-mono truncate">
                        • {edge.relationship.replace('_', ' ')} → {peer}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
