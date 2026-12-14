import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { BattlePage } from '@/features/battles/BattlePage';
import { ComparePage } from '@/features/battles/ComparePage';
import { DemoList } from '@/features/battles/DemoList';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<DemoList />} />
        <Route path="/battle/:id" element={<BattlePage />} />
        {/* development tool: the recording next to a re-simulation in the browser */}
        <Route path="/dev/compare/:id" element={<ComparePage />} />
      </Routes>
    </BrowserRouter>
  );
}
