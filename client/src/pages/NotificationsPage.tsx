import { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatTimeAgo } from '../lib/utils';
import { Button, Card, Badge, EmptyState } from '../components/ui/primitives';
import type { NotificationItem } from '../types';

export function NotificationsPage() {
  const [items, setItems] = useState<NotificationItem[]>([]);

  const load = async () => {
    const data = await apiRequest<{ notifications: NotificationItem[] }>('/api/notifications');
    setItems(data.notifications);
  };

  useEffect(() => {
    void load();
  }, []);

  const readAll = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    await load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notification Center</h1>
          <p className="text-sm text-muted-foreground">Real-time alerts for verifications, approvals, applications, and deadlines.</p>
        </div>
        <Button variant="outline" size="sm" onClick={readAll}>
          <CheckCheck className="h-4 w-4" /> Mark All Read
        </Button>
      </div>

      {items.length === 0 ? (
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
                <span className="shrink-0 text-[11px] text-muted-foreground">{formatTimeAgo(n.created_at)}</span>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
