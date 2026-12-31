import React, { useState, useEffect } from 'react';
import { RefreshCw, Server } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/lib/supabase';

interface SystemMetrics {
  cpu: number;
  memory: number;
  disk: number;
  network: string;
}

interface NodeStatus {
  name: string;
  region: string;
  cpu: number;
  memory: number;
  disk: number;
  status: 'Operational' | 'Degraded' | 'Down';
}

interface InfrastructureData {
  metrics: SystemMetrics;
  nodes: NodeStatus[];
}

export default function InfrastructureSettings() {
  const [data, setData] = useState<InfrastructureData | null>(null);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('No session');

      const response = await fetch('/api/admin/infrastructure', {
        headers: {
          Authorization: `Bearer ${session.access_token}`
        }
      });

      if (!response.ok) {
        throw new Error('Failed to fetch infrastructure data');
      }

      const result = await response.json();
      setData(result);
      
      toast({
        title: "System status updated",
        description: "Infrastructure metrics have been refreshed.",
      });
    } catch (error: any) {
      toast({
        variant: "destructive",
        title: "Error fetching data",
        description: error.message,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // Auto-refresh every 30 seconds
    const interval = setInterval(fetchData, 30000);
    return () => clearInterval(interval);
  }, []);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-64">
        <RefreshCw className="h-4 w-4 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const metrics = data?.metrics || { cpu: 0, memory: 0, disk: 0, network: '0 B/s' };
  const nodes = data?.nodes || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-[28px] font-medium leading-tight text-foreground">Infrastructure status</h2>
          <p className="text-sm text-muted-foreground mt-1">Monitor server performance and resource utilization.</p>
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          <Button variant="outline" onClick={fetchData} disabled={loading} className="w-full sm:w-auto">
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Refresh status
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Total CPU usage</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-medium leading-none tabular-nums text-foreground">{metrics.cpu}%</div>
            <Progress value={metrics.cpu} className="h-2 mt-3 bg-muted [&>div]:bg-primary" />
            <p className="text-[13px] text-muted-foreground mt-3">
              Across all nodes
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Memory usage</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-medium leading-none tabular-nums text-foreground">{metrics.memory}%</div>
            <Progress value={metrics.memory} className="h-2 mt-3 bg-muted [&>div]:bg-primary" />
            <p className="text-[13px] text-muted-foreground mt-3">
              Stable over last 24h
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Disk usage</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-medium leading-none tabular-nums text-foreground">{metrics.disk}%</div>
            <Progress value={metrics.disk} className="h-2 mt-3 bg-muted [&>div]:bg-primary" />
            <p className="text-[13px] text-muted-foreground mt-3">
              System storage capacity
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Network I/O</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-medium leading-none tabular-nums text-foreground">{metrics.network}</div>
            <p className="text-[13px] text-muted-foreground mt-3">
              Current throughput
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base font-medium">Node status</CardTitle>
          <CardDescription>Health status of all system nodes</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto w-full">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Node</TableHead>
                  <TableHead>Region</TableHead>
                  <TableHead>CPU</TableHead>
                  <TableHead>Memory</TableHead>
                  <TableHead>Disk</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {nodes.map((node, index) => (
                  <TableRow key={index}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <Server className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
                        {node.name}
                      </div>
                    </TableCell>
                    <TableCell>{node.region}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="w-8 text-right text-xs tabular-nums text-muted-foreground">{node.cpu}%</span>
                        <Progress value={node.cpu} className="h-2 w-24 bg-muted [&>div]:bg-primary" />
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="w-8 text-right text-xs tabular-nums text-muted-foreground">{node.memory}%</span>
                        <Progress value={node.memory} className="h-2 w-24 bg-muted [&>div]:bg-primary" />
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="w-8 text-right text-xs tabular-nums text-muted-foreground">{node.disk}%</span>
                        <Progress value={node.disk} className="h-2 w-24 bg-muted [&>div]:bg-primary" />
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1.5 text-[13px] text-foreground">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            node.status === 'Operational'
                              ? 'bg-emerald-500'
                              : node.status === 'Degraded'
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                          }`}
                          aria-hidden="true"
                        />
                        {node.status}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
