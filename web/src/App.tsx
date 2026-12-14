import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { BattlePage } from '@/features/battles/BattlePage';
import { DemoList } from '@/features/battles/DemoList';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<DemoList />} />
        <Route path="/battle/:id" element={<BattlePage />} />
      </Routes>
    </BrowserRouter>
  );
}
