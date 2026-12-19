import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AdminPage } from '@/features/admin/AdminPage';
import { AdminObserverPage } from '@/features/admin/AdminObserverPage';
import { AuthProvider, RequireAuth } from '@/features/auth/AuthContext';
import { AccountPage, Home, LoginPage, RegisterPage } from '@/features/auth/AuthPages';
import { Layout } from '@/features/auth/Layout';
import { DesignerPage } from '@/features/arena/DesignerPage';
import { DesignsPage } from '@/features/arena/DesignsPage';
import { RoundPage } from '@/features/arena/RoundPage';
import { ArenaBattlePage, BattlePage, GalaxyBattlePage, ObserverBattlePage } from '@/features/battles/BattlePage';
import { ComparePage } from '@/features/battles/ComparePage';
import { SimulatorPage } from '@/features/battles/SimulatorPage';
import { DemoList } from '@/features/battles/DemoList';
import { MockupPage } from '@/features/mockups/MockupGame';
import { PlanetMockup } from '@/features/mockups/PlanetMockup';
import { DesignLabPage } from '@/features/arena/DesignLabPage';
import { MockupLayout } from '@/features/mockups/MockupLayout';
import { OrdersPage } from '@/features/games/OrdersPage';
import { EmpirePage } from '@/features/games/EmpirePage';
import { GalaxyDesignsPage } from '@/features/games/GalaxyDesignsPage';
import { ProductionPage } from '@/features/games/ProductionPage';
import { CommandPage } from '@/features/games/CommandPage';
import { DiplomacyPage } from '@/features/games/DiplomacyPage';
import { MarketPage } from '@/features/games/MarketPage';
import { ReportsPage } from '@/features/games/ReportsPage';
import { ResearchPage } from '@/features/games/ResearchPage';
import { DemoGalaxyPage } from '@/features/games/DemoGalaxyPage';
import { GalaxyPage } from '@/features/games/GalaxyPage';
import { GameList, GamePage } from '@/features/games/GamePages';

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/game-demo" element={<DemoGalaxyPage />} />
            <Route path="/game-demo/orders" element={<OrdersPage demo />} />
            <Route path="/game-demo/empire" element={<EmpirePage demo />} />
            <Route path="/game-demo/designs" element={<GalaxyDesignsPage demo />} />
            <Route path="/game-demo/designs/new/:kind" element={<DesignerPage galaxy="demo" />} />
            <Route path="/game-demo/designs/:designRef" element={<DesignerPage galaxy="demo" />} />
            <Route path="/game-demo/production" element={<ProductionPage demo />} />
            <Route path="/game-demo/command" element={<CommandPage demo />} />
            <Route path="/game-demo/diplomacy" element={<DiplomacyPage demo />} />
            <Route path="/game-demo/market" element={<MarketPage demo />} />
            <Route path="/game-demo/reports" element={<ReportsPage demo />} />
            <Route path="/game-demo/research" element={<ResearchPage demo />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route element={<RequireAuth />}>
              <Route path="/account" element={<AccountPage />} />
              <Route path="/games" element={<GameList />} />
              <Route path="/games/:id" element={<GamePage />} />
              <Route path="/games/:id/galaxy" element={<GalaxyPage />} />
              <Route path="/games/:id/orders" element={<OrdersPage />} />
              <Route path="/games/:id/empire" element={<EmpirePage />} />
              <Route path="/games/:id/designs" element={<GalaxyDesignsPage />} />
              <Route path="/games/:id/designs/new/:kind" element={<DesignerPage galaxy="live" />} />
              <Route path="/games/:id/designs/:designRef" element={<DesignerPage galaxy="live" />} />
              <Route path="/games/:id/production" element={<ProductionPage />} />
              <Route path="/games/:id/command" element={<CommandPage />} />
              <Route path="/games/:id/diplomacy" element={<DiplomacyPage />} />
              <Route path="/games/:id/market" element={<MarketPage />} />
              <Route path="/games/:id/reports" element={<ReportsPage />} />
              <Route path="/games/:id/research" element={<ResearchPage />} />
              <Route path="/designs" element={<DesignsPage />} />
              <Route path="/designs/new/:kind" element={<DesignerPage />} />
              <Route path="/designs/:id" element={<DesignerPage />} />
              <Route path="/games/:id/rounds/:round" element={<RoundPage />} />
              <Route path="/admin" element={<AdminPage />} />
            </Route>

          </Route>
          <Route element={<MockupLayout />}>
            <Route path="/mockups" element={<Navigate to="/mockups/planet" replace />} />
            <Route path="/mockups/planet" element={<PlanetMockup />} />
            <Route path="/mockups/design-lab" element={<DesignLabPage />} />
            <Route path="/mockups/battles" element={<DemoList />} />
            <Route path="/mockups/simulator" element={<SimulatorPage />} />
            {['movement', 'shipyard', 'military', 'designs', 'research', 'trade', 'market', 'market-history', 'diplomacy', 'captains', 'orders', 'mail', 'history', 'settings', 'lobby'].map((page) => (
              <Route key={page} path={`/mockups/${page}`} element={<MockupPage page={page} />} />
            ))}
          </Route>
          <Route path="/planet" element={<Navigate to="/mockups/planet" replace />} />
          <Route path="/demos" element={<Navigate to="/mockups/battles" replace />} />
          {/* the battle viewer takes the whole screen */}
          <Route element={<RequireAuth />}>
            <Route path="/admin/games/:id/observe" element={<AdminObserverPage />} />
            <Route path="/games/:id/rounds/:round/battle" element={<ArenaBattlePage />} />
            <Route path="/games/:id/battles/:battleId" element={<GalaxyBattlePage />} />
            <Route path="/admin/games/:id/observe/:empireId/battles/:battleId" element={<ObserverBattlePage />} />
          </Route>
          <Route path="/game-demo/battles/:battleId" element={<GalaxyBattlePage demo />} />
          <Route path="/simulator" element={<Navigate to="/mockups/simulator" replace />} />
          <Route path="/battle/:id" element={<BattlePage />} />
          {/* development tool: the recording next to a re-simulation in the browser */}
          <Route path="/dev/compare/:id" element={<ComparePage />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
