import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Field, Input, NativeSelect } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ResearchTree } from './ResearchTree';

type Order = { id: number; description: string; research?: { technologyId: string; points: number } };
type DemoState = {
  turn: number;
  orders: Order[];
  messages: string[];
  addOrder: (description: string, research?: Order['research']) => void;
  cancelOrder: (id: number) => void;
  advance: () => void;
};
const DemoContext = createContext<DemoState | null>(null);

export function MockupProvider({ children }: { children: ReactNode }) {
  const [turn, setTurn] = useState(12);
  const [orders, setOrders] = useState<Order[]>([]);
  const [messages, setMessages] = useState(['Turn 12 report: Vesper completed a crystal mine.', 'Welcome, Commander. Your fleet awaits orders at Halcyon.']);
  function addOrder(description: string, research?: Order['research']) {
    setOrders((current) => {
      const otherOrders = research ? current.filter((order) => order.research?.technologyId !== research.technologyId) : current;
      if (research?.points === 0) return otherOrders;
      return [...otherOrders, { id: Date.now() + Math.random(), description, research }];
    });
  }
  function advance() {
    setMessages((current) => [`Turn ${turn + 1} report: ${orders.length} demo orders processed.`, ...current]);
    setOrders([]);
    setTurn((current) => current + 1);
  }
  return <DemoContext.Provider value={{ turn, orders, messages, addOrder, cancelOrder: (id) => setOrders((current) => current.filter((order) => order.id !== id)), advance }}>{children}</DemoContext.Provider>;
}

function useDemo() {
  const state = useContext(DemoContext);
  if (!state) throw new Error('MockupProvider is missing');
  return state;
}

const planets = ['Halcyon', 'Vesper', 'Nereid'];
const ships = ['Resolute · Cruiser', 'Vigilant · Frigate', 'Pathfinder · Scout'];
const options = {
  movement: { title: 'Fleet and regiment movement', description: 'Choose a force and destination to queue a warp order.', fields: [['Force', [...ships, '1st Marine Regiment', '2nd Marine Regiment']], ['Destination', planets]], action: 'Queue movement' },
  shipyard: { title: 'Shipyard', description: 'Build ships or schedule work on the fleet at a shipyard.', fields: [['Planet', planets], ['Work', ['Build Cruiser', 'Build Frigate', 'Build Scout', 'Repair Resolute', 'Upgrade Vigilant']]], action: 'Queue shipyard work' },
  military: { title: 'Military industry', description: 'Recruit and maintain regiments on your planets.', fields: [['Planet', planets], ['Work', ['Recruit marines', 'Restore 1st Marines', 'Upgrade 2nd Marines']]], action: 'Queue military work' },
  trade: { title: 'Trade routes', description: 'Send resources between connected planets.', fields: [['From', planets], ['To', [...planets].reverse()], ['Cargo', ['Alloy', 'Energy Crystals', 'Intelligent Arrays']], ['Schedule', ['Every turn', 'One time']]], action: 'Create route' },
  market: { title: 'Galactic market', description: 'Place a resource order for a planet. Prices shown are sample values.', fields: [['Planet', planets], ['Order', ['Buy', 'Sell']], ['Resource', ['Alloy', 'Energy Crystals', 'Intelligent Arrays']], ['Amount', ['25', '50', '100']]], action: 'Place order' },
  diplomacy: { title: 'Diplomacy', description: 'Review your relations and queue an action with another empire.', fields: [['Empire', ['Orion League · Neutral', 'Sable Dominion · Hostile', 'Aurora Compact · Friendly']], ['Action', ['Improve relations', 'Reduce relations', 'Send 100 credits']]], action: 'Queue action' },
  captains: { title: 'Ships and captains', description: 'Review a ship and assign a captain to its command.', fields: [['Ship', ships], ['Captain', ['Admiral Rowan · 10,000 XP', 'Commander Vale · 4,000 XP', 'Lieutenant Chen · 1,000 XP']]], action: 'Assign captain' },
} as const;
type FormPage = keyof typeof options;

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <Card><CardHeader><CardTitle>{title}</CardTitle></CardHeader><CardContent className="space-y-4">{children}</CardContent></Card>;
}

function PendingOrders() {
  const { orders, cancelOrder } = useDemo();
  return <Panel title="Pending orders">{orders.length === 0 ? <p className="text-sm text-muted-foreground">No orders queued.</p> : <ul className="space-y-2">{orders.map((order) => <li key={order.id} className="flex items-center justify-between gap-3 text-sm"><span>{order.description}</span><Button size="sm" variant="ghost" onClick={() => cancelOrder(order.id)}>Cancel</Button></li>)}</ul>}</Panel>;
}

function OrderForm({ page }: { page: FormPage }) {
  const config = options[page];
  const { addOrder } = useDemo();
  const [values, setValues] = useState<string[]>(() => config.fields.map(([, choices]) => choices[0]));
  const [notice, setNotice] = useState('');
  return <div className="grid gap-4 lg:grid-cols-2"><Panel title={config.title}><p className="text-sm text-muted-foreground">{config.description}</p><form className="space-y-4" onSubmit={(event) => { event.preventDefault(); addOrder(`${config.title}: ${values.join(' · ')}`); setNotice('Order added to the demo queue.'); }}>
    {config.fields.map(([label, choices], index) => <Field key={label} label={label} htmlFor={`${page}-${index}`}><NativeSelect id={`${page}-${index}`} value={values[index]} onChange={(event) => setValues((current) => current.map((value, i) => i === index ? event.target.value : value))}>{choices.map((choice) => <option key={choice}>{choice}</option>)}</NativeSelect></Field>)}
    <Button type="submit">{config.action}</Button><p role="status" className="text-sm text-muted-foreground">{notice}</p>
  </form></Panel><PendingOrders /></div>;
}

export function MockupPage({ page }: { page: string }) {
  const { turn, messages, advance, addOrder, orders } = useDemo();
  const [subject, setSubject] = useState('');
  const [notice, setNotice] = useState('');
  if (page === 'research') return <ResearchTree addOrder={addOrder} orders={orders} />;
  if (page in options) return <OrderForm key={page} page={page as FormPage} />;
  if (page === 'orders') return <div className="space-y-4"><Panel title={`Round ${turn}`}><p className="text-sm text-muted-foreground">Review your orders before ending the turn.</p><Button onClick={advance}>End demo turn</Button></Panel><PendingOrders /></div>;
  if (page === 'mail') return <div className="grid gap-4 lg:grid-cols-2"><Panel title="Messages">{messages.map((message, index) => <p key={index} className="border-b border-border pb-3 text-sm">{message}</p>)}</Panel><Panel title="Send a message"><Field label="Message" htmlFor="demo-message"><Input id="demo-message" value={subject} onChange={(event) => setSubject(event.target.value)} /></Field><Button disabled={!subject.trim()} onClick={() => { addOrder(`Message: ${subject}`); setSubject(''); setNotice('Message queued.'); }}>Queue message</Button><p role="status">{notice}</p></Panel></div>;
  if (page === 'history') return <Panel title="Battle history"><p className="text-sm text-muted-foreground">Turn 11 · Battle of Vesper · Victory</p><p className="text-sm text-muted-foreground">Turn 9 · Battle of Halcyon · Defeat</p><Link className="text-sm underline" to="/mockups/battles">Watch demo battles</Link></Panel>;
  if (page === 'market-history') return <Panel title="Market history"><p className="text-sm text-muted-foreground">Sample prices over recent turns</p><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Resource</th><th>Turn 10</th><th>Turn 11</th><th>Turn 12</th></tr></thead><tbody>{[['Alloy', '8', '9', '10'], ['Energy Crystals', '12', '11', '13'], ['Intelligent Arrays', '17', '19', '18']].map((row) => <tr key={row[0]}>{row.map((cell) => <td className="border-t border-border py-2" key={cell}>{cell}</td>)}</tr>)}</tbody></table></div></Panel>;
  if (page === 'settings') return <Panel title="Empire options"><p className="text-sm text-muted-foreground">Manage your empire during the game.</p><div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setNotice('Vacation mode selected for this demo.')}>Vacation mode</Button><Button variant="destructive" onClick={() => setNotice('Surrender selected for this demo.')}>Surrender</Button></div><p role="status">{notice}</p></Panel>;
  if (page === 'designs') return <Panel title="Ship and drone designs"><p className="text-sm text-muted-foreground">The existing designer provides hull selection and quadrant loadouts.</p><div className="space-y-2 text-sm"><p>Resolute · Cruiser</p><p>Vigilant · Frigate</p><p>Pathfinder · Scout</p></div><Link className="text-sm underline" to="/designs">Open designs</Link></Panel>;
  return <Panel title="Game lobby"><p className="text-sm text-muted-foreground">The existing lobby supports game creation, joining, and turn readiness.</p><p className="text-sm">Andromeda · Galaxy game · 3 of 4 players</p><Link className="text-sm underline" to="/games">Open games</Link></Panel>;
}
