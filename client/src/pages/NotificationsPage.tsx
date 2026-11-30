import { Page } from '../layouts/Shell';
import { Card, PageHeader } from '../components/ui';
import { NotificationList } from '../components/Notifications';
import { useI18n } from '../lib/i18n';
export default function NotificationsPage() {
  const { t } = useI18n();
  return <Page><PageHeader title={t('Notifications')} lede="Updates on your leads, approvals, payments and tickets" /><Card><NotificationList /></Card></Page>;
}
