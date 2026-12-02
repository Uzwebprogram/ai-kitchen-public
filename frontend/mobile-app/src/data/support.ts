import type { TicketStatus, TicketType } from '../api/operations';

type L = (uz: string, ru: string, en: string) => string;

export const typeLabel = (L: L, t: TicketType) =>
  ({
    recipe: L('Retsept', 'Рецепт', 'Recipe'),
    payment: L('Toʻlov', 'Оплата', 'Payment'),
    app: L('Ilova', 'Приложение', 'App'),
    account: L('Akkaunt', 'Аккаунт', 'Account'),
    device: L('Qurilma', 'Устройство', 'Device'),
    other: L('Boshqa', 'Другое', 'Other'),
  })[t];

export const statusLabel = (L: L, s: TicketStatus) =>
  ({
    open: L('Ochiq', 'Открыто', 'Open'),
    in_progress: L('Koʻrib chiqilmoqda', 'В работе', 'In progress'),
    waiting_customer: L('Javobingiz kutilmoqda', 'Ждём вашего ответа', 'Waiting for you'),
    resolved: L('Hal qilindi', 'Решено', 'Resolved'),
    closed: L('Yopildi', 'Закрыто', 'Closed'),
  })[s];

export const statusTone = (s: TicketStatus): 'default' | 'warn' | 'gray' => (s === 'waiting_customer' ? 'warn' : s === 'resolved' || s === 'closed' ? 'gray' : 'default');

export const shortDate = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
