import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { ProduceKey } from '../components/Food';
import { ToastProvider } from '../components/kit';

// Prototype state for screens whose services are not built yet (scanner, live cooking,
// payments, rewards, waitlist). Lives in memory only.
export type ScanItem = {
  n: string;
  p: ProduceKey;
  q: string;
  e: string | null;
  low?: boolean;
};

const ITEMS: ScanItem[] = [
  { n: 'Pomidor', p: 'tomato', q: '~4 dona', e: '26.11' },
  { n: 'Sabzi', p: 'carrot', q: '~1 kg', e: null },
  { n: 'Tuxum', p: 'egg', q: '6 dona', e: '30.11' },
  { n: 'Kartoshka', p: 'potato', q: '~1,5 kg', e: null },
  { n: 'Mol goʻshti', p: 'meat', q: '~500 g', e: '23.11' },
  { n: 'Koʻkat (shivit)', p: 'greens', q: '1 bogʻ', e: null },
  { n: 'Piyozmi?', p: 'onion', q: '~3 dona', e: null, low: true },
];

type Demo = {
  items: ScanItem[];
  confirmItem: (i: number) => void;
  removeItem: (i: number) => void;
  checked: number[];
  toggleChecked: (i: number) => void;
  startOpt: number;
  setStartOpt: (i: number) => void;
  serv: number;
  setServ: (n: number) => void;
  premium: boolean;
  setPremium: (v: boolean) => void;
  plan: 'year' | 'month';
  setPlan: (p: 'year' | 'month') => void;
  interest: boolean;
  setInterest: (v: boolean) => void;
  chans: string[];
  toggleChan: (c: string) => void;
  consent: boolean;
  setConsent: (v: boolean) => void;
  marketing: boolean;
  setMarketing: (v: boolean) => void;
  linked: Record<'phone' | 'telegram' | 'google' | 'apple', boolean>;
  toggleLinked: (k: 'phone' | 'telegram' | 'google' | 'apple') => boolean;
  rating: number;
  setRating: (n: number) => void;
};

const Ctx = createContext<Demo | null>(null);

export function DemoProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState(ITEMS);
  const [checked, setChecked] = useState([0, 1, 2, 3, 6, 7]);
  const [startOpt, setStartOpt] = useState(3);
  const [serv, setServ] = useState(4);
  const [premium, setPremium] = useState(false);
  const [plan, setPlan] = useState<'year' | 'month'>('year');
  const [interest, setInterest] = useState(false);
  const [chans, setChans] = useState(['Telegram']);
  const [consent, setConsent] = useState(true);
  const [marketing, setMarketing] = useState(false);
  const [linked, setLinked] = useState({
    phone: true,
    telegram: false,
    google: false,
    apple: false,
  });
  const [rating, setRating] = useState(5);

  const value = useMemo<Demo>(
    () => ({
      items,
      confirmItem: (i) => setItems((s) => s.map((x, j) => (j === i ? { ...x, n: 'Piyoz', low: false } : x))),
      removeItem: (i) => setItems((s) => s.filter((_, j) => j !== i)),
      checked,
      toggleChecked: (i) => setChecked((s) => (s.includes(i) ? s.filter((x) => x !== i) : [...s, i])),
      startOpt,
      setStartOpt,
      serv,
      setServ: (n) => setServ(Math.min(12, Math.max(1, n))),
      premium,
      setPremium,
      plan,
      setPlan,
      interest,
      setInterest,
      chans,
      toggleChan: (c) => setChans((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c])),
      consent,
      setConsent,
      marketing,
      setMarketing,
      linked,
      toggleLinked: (k) => {
        const count = Object.values(linked).filter(Boolean).length;
        if (linked[k] && count === 1) return false;
        setLinked({ ...linked, [k]: !linked[k] });
        return true;
      },
      rating,
      setRating,
    }),
    [items, checked, startOpt, serv, premium, plan, interest, chans, consent, marketing, linked, rating],
  );
  return (
    <Ctx.Provider value={value}>
      <ToastProvider>{children}</ToastProvider>
    </Ctx.Provider>
  );
}

export function useDemo(): Demo {
  const v = useContext(Ctx);
  if (!v) throw new Error('useDemo outside DemoProvider');
  return v;
}
