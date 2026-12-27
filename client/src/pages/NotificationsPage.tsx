import { useEffect, useState } from 'react';
import { Bell, Check, CheckCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatTimeAgo } from '../lib/utils';
import { Button, Card, Badge, EmptyState, Skeleton } from '../components/ui/primitives';
import type { NotificationItem } from '../types';

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);

  const load = async () => {
    const data = await apiRequest<{ notifications: NotificationItem[] }>('/api/notifications');
    setItems(data.notifications);
    setLoading(false);
  };

  useEffect(() => {
    void load().catch(() => setLoading(false));
  }, []);

  const markRead = async (id: string) => {
    setUpdating(id);
    try {
      await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
      setItems((current) => current.map((item) => item.id === id ? { ...item, is_read: true } : item));
    } finally {
      setUpdating(null);
    }
  };

  const readAll = async () => {
    setUpdating('all');
    try {
      await apiRequest('/api/notifications/read-all', { method: 'POST' });
      setItems((current) => current.map((item) => ({ ...item, is_read: true })));
    } finally {
      setUpdating(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notification Center</h1>
          <p className="text-sm text-muted-foreground">Real-time alerts for verifications, approvals, applications, and deadlines.</p>
        </div>
        <Button variant="outline" size="sm" disabled={updating !== null || !items.some((item) => !item.is_read)} onClick={() => void readAll().catch(() => undefined)}>
          <CheckCheck className="h-4 w-4" /> Mark All Read
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">{[1, 2, 3].map((n) => <Skeleton key={n} className="h-20" />)}</div>
      ) : items.length === 0 ? (
        <EmptyState icon={<Bell className="h-5 w-5" />} title="All caught up" description="No notifications yet." />
      ) : (
        <div className="space-y-3">
          {items.map((n) => (
            <Card key={n.id} className={`p-4 ${n.is_read ? 'opacity-70' : 'border-primary/40'}`}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold">{n.title}</p>
                    <Badge variant={n.severity === 'warning' ? 'warning' : n.severity === 'success' ? 'success' : 'secondary'}>
                      {n.category}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{n.message}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className="text-[11px] text-muted-foreground">{formatTimeAgo(n.created_at)}</span>
                  {!n.is_read && <Button size="sm" variant="ghost" disabled={updating !== null} onClick={() => void markRead(n.id).catch(() => undefined)}><Check className="h-3.5 w-3.5" /> Mark read</Button>}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
