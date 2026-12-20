'use client';

import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Activity,
  Clock,
  Wifi,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getHealth } from '@/lib/api';

type HealthStatus = 'healthy' | 'degraded' | 'down';

interface ServiceHealth {
  service: string;
  status: HealthStatus;
  latency: string;
  uptime: string;
  lastCheck: string;
  error?: string;
}

const statusConfig: Record<
  HealthStatus,
  {
    icon: React.ElementType;
    label: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  healthy: {
    icon: CheckCircle2,
    label: 'Healthy',
    badgeClass: 'badge-green',
    dotClass: 'bg-emerald-400',
  },
  degraded: {
    icon: AlertTriangle,
    label: 'Degraded',
    badgeClass: 'badge-yellow',
    dotClass: 'bg-yellow-400',
  },
  down: {
    icon: XCircle,
    label: 'Down',
    badgeClass: 'badge-red',
    dotClass: 'bg-red-400',
  },
};

export default function HealthPage() {
  const [services, setServices] = useState<ServiceHealth[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefresh, setLastRefresh] = useState(new Date());

  async function refresh() {
    try {
      setRefreshing(true);
      const data = await getHealth();
      const now = new Date();
      setLastRefresh(now);
      setServices(
        data.checks.map((c) => ({
          service: c.name,
          status: c.status === 'pass' ? 'healthy' : 'down',
          latency: `${c.latencyMs}ms`,
          uptime: c.status === 'pass' ? '100%' : '0%',
          lastCheck: now.toLocaleTimeString(),
          error: c.error,
        })),
      );
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  const healthy = services.filter((s) => s.status === 'healthy').length;
  const degraded = services.filter((s) => s.status === 'degraded').length;
  const down = services.filter((s) => s.status === 'down').length;
  const overallStatus: HealthStatus = down > 0 ? 'down' : degraded > 0 ? 'degraded' : 'healthy';

  return (
    <div className="space-y-5 animate-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[hsl(var(--foreground))]">System Health</h1>
          <p className="text-sm text-[hsl(var(--muted-foreground))] mt-1">
            Real-time status of all Trimly services.
          </p>
        </div>
        <button onClick={refresh} disabled={refreshing} className="btn-secondary">
          <RefreshCw className={cn('w-4 h-4', refreshing && 'animate-spin')} />
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {/* Overall Status Banner */}
      <div
        className={cn(
          'card p-5',
          overallStatus === 'healthy' && 'border-emerald-500/30 bg-emerald-500/5',
          overallStatus === 'degraded' && 'border-yellow-500/30 bg-yellow-500/5',
          overallStatus === 'down' && 'border-red-500/30 bg-red-500/5',
        )}
      >
        <div className="flex items-center gap-4">
          <div
            className={cn(
              'w-12 h-12 rounded-xl flex items-center justify-center',
              overallStatus === 'healthy' && 'bg-emerald-500/15',
              overallStatus === 'degraded' && 'bg-yellow-500/15',
              overallStatus === 'down' && 'bg-red-500/15',
            )}
          >
            {overallStatus === 'healthy' && <CheckCircle2 className="w-6 h-6 text-emerald-400" />}
            {overallStatus === 'degraded' && <AlertTriangle className="w-6 h-6 text-yellow-400" />}
            {overallStatus === 'down' && <XCircle className="w-6 h-6 text-red-400" />}
          </div>
          <div className="flex-1">
            <h2 className="font-semibold text-lg text-[hsl(var(--foreground))]">
              {overallStatus === 'healthy' && 'All Systems Operational'}
              {overallStatus === 'degraded' && 'Partial Service Degradation'}
              {overallStatus === 'down' && 'Critical Service Outage'}
            </h2>
            <p className="text-sm text-[hsl(var(--muted-foreground))]">
              Last checked:{' '}
              {lastRefresh.toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </p>
          </div>
          <div className="hidden md:flex items-center gap-6">
            <div className="text-center">
              <p className="text-xl font-bold text-emerald-400">{healthy}</p>
              <p className="text-xs text-[hsl(var(--muted-foreground))]">Healthy</p>
            </div>
            <div className="text-center">
              <p className="text-xl font-bold text-yellow-400">{degraded}</p>
              <p className="text-xs text-[hsl(var(--muted-foreground))]">Degraded</p>
            </div>
            <div className="text-center">
              <p className="text-xl font-bold text-red-400">{down}</p>
              <p className="text-xs text-[hsl(var(--muted-foreground))]">Down</p>
            </div>
          </div>
        </div>
      </div>

      {/* Services Table */}
      <div className="card overflow-hidden">
        <div className="px-5 py-4 border-b border-[hsl(var(--border))] flex items-center gap-2">
          <Activity className="w-4 h-4 text-brand-400" />
          <h2 className="font-semibold text-[hsl(var(--foreground))]">Service Status</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-[hsl(var(--border))]">
              <tr>
                <th className="text-left px-5 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">
                  Service
                </th>
                <th className="text-center px-5 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider">
                  Status
                </th>
                <th className="text-center px-5 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider hidden sm:table-cell">
                  <span className="inline-flex items-center gap-1">
                    <Wifi className="w-3 h-3" />
                    Latency
                  </span>
                </th>
                <th className="text-center px-5 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider hidden md:table-cell">
                  Uptime
                </th>
                <th className="text-center px-5 py-3 text-xs font-semibold text-[hsl(var(--muted-foreground))] uppercase tracking-wider hidden lg:table-cell">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    Last Check
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[hsl(var(--border)/0.5)]">
              {services.map((service) => {
                const config = statusConfig[service.status];
                const StatusIcon = config.icon;
                return (
                  <tr key={service.service} className="table-row-hover">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="relative">
                          <div className={cn('w-2.5 h-2.5 rounded-full', config.dotClass)} />
                          {service.status === 'healthy' && (
                            <div
                              className={cn(
                                'absolute inset-0 rounded-full animate-ping opacity-50',
                                config.dotClass,
                              )}
                            />
                          )}
                        </div>
                        <span className="font-medium text-[hsl(var(--foreground))]">
                          {service.service}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-center">
                      <span className={cn(config.badgeClass, 'inline-flex items-center gap-1.5')}>
                        <StatusIcon className="w-3 h-3" />
                        {config.label}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-center hidden sm:table-cell">
                      <span
                        className={cn(
                          'font-mono text-xs font-medium',
                          parseInt(service.latency) < 20
                            ? 'text-emerald-400'
                            : parseInt(service.latency) < 50
                              ? 'text-yellow-400'
                              : 'text-red-400',
                        )}
                      >
                        {service.latency}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-center hidden md:table-cell">
                      <span
                        className={cn(
                          'text-xs font-medium',
                          parseFloat(service.uptime) >= 99.9
                            ? 'text-emerald-400'
                            : parseFloat(service.uptime) >= 99
                              ? 'text-yellow-400'
                              : 'text-red-400',
                        )}
                      >
                        {service.uptime}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-center hidden lg:table-cell">
                      <span className="text-xs text-[hsl(var(--muted-foreground))]">
                        {service.error
                          ? `${service.lastCheck} (${service.error})`
                          : service.lastCheck}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-6 text-xs text-[hsl(var(--muted-foreground))]">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-emerald-400" />
          Healthy — all requests processing normally
        </div>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-yellow-400" />
          Degraded — elevated latency or reduced capacity
        </div>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-red-400" />
          Down — service unavailable
        </div>
      </div>
    </div>
  );
}
