// The typed client for the server's JSON API. The types come from schema/openapi.json (npm run gen:api -w web).
import type { components } from './schema';

export type Schemas = components['schemas'];
export type Game = Schemas['GameOut'];
export type GalaxyMap = Schemas['GalaxyMapOut'];
export type CityAllocation = Schemas['CityAllocationIn'];
export type Research = Schemas['ResearchOut'];
export type GalaxyMessage = Schemas['GalaxyMessageOut'];
export type GalaxyBattle = Schemas['GalaxyBattleOut'];
export type GalaxyMessageIn = Schemas['GalaxyMessageIn'];
export type GalaxyUnit = Schemas['GalaxyUnitOut'];
export type UnitMovement = Schemas['UnitMovementIn'];
export type UnitMovementDestination = Schemas['UnitMovementDestinationOut'];
export type UnitMovementPreview = Schemas['UnitMovementPreviewIn'];
export type TradeRoute = Schemas['TradeRouteIn'];
export type TradePath = Schemas['TradePathOut'];
export type Production = Schemas['ProductionOut'];
export type ProductionOrder = Schemas['ProductionOrderIn'];
export type ProductionPreview = Schemas['ProductionPreviewOut'];
export type Command = Schemas['CommandOut'];
export type Diplomacy = Schemas['DiplomacyOut'];
export type Market = Schemas['MarketOut'];
export type MarketOrder = Schemas['MarketOrderIn'];
export type Account = Schemas['AccountOut'];
export type AdminAccount = Schemas['AdminAccountOut'];
export type AuthConfig = Schemas['AuthConfig'];
export type MapInfo = Schemas['MapOut'];
export type AdminStatus = Schemas['AdminStatus'];
export type GameCreate = Schemas['GameCreateIn'];
export type DesignIn = Schemas['DesignIn'];
export type GalaxyDesigner = Schemas['GalaxyDesignerOut'];
export type DesignOut = Schemas['DesignOut'];
export type DesignCheck = Schemas['DesignCheck'];
export type DesignStats = Schemas['DesignStats'];
export type QuadSpec = Schemas['QuadSpec'];
export type WeaponSpec = Schemas['WeaponSpec'];
export type Catalog = Schemas['CatalogOut'];
export type ArenaState = Schemas['ArenaOut'];
export type FleetIn = Schemas['FleetIn'];
export type FleetOut = Schemas['FleetOut'];
export type RoundOut = Schemas['RoundOut'];
export type PlaceOut = Schemas['PlaceOut'];
export type StandingOut = Schemas['StandingOut'];
export type DesignFile = Schemas['DesignExportOut'];

const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const init: RequestInit = { method, signal, credentials: 'same-origin', headers: { 'X-Cosmica-Client': 'web' } };
  if (body !== undefined) {
    (init.headers as Record<string, string>)['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, init);
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // not JSON (a proxy error page, for example)
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'error', err?.message ?? `The server answered ${res.status}.`);
  }
  return data as T;
}

const get = <T>(path: string) => request<T>('GET', path);
const post = <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {});

export const api = {
  designLabCatalog: () => get<Catalog>('/demo/design-lab/catalog'),
  designLabCheck: (design: DesignIn) => post<DesignCheck>('/demo/design-lab/check', design),
  config: () => get<AuthConfig>('/auth/config'),
  me: () => get<Account>('/auth/me'),
  login: (email: string, password: string) => post<Schemas['AuthOut']>('/auth/login', { email, password }),
  register: (b: Schemas['RegisterIn']) => post<Schemas['AuthOut']>('/auth/register', b),
  logout: () => post<void>('/auth/logout'),
  changeNickname: (nickname: string) => post<Account>('/auth/nickname', { nickname }),
  changePassword: (current_password: string, new_password: string) =>
    post<Account>('/auth/password', { current_password, new_password }),

  demoProduction: () => get<Production>('/demo/production'),
  galaxyBattles: (base: string) => get<GalaxyBattle[]>(`${base}/battles`),
  galaxyBattle: (base: string, battleId: string) => get<GalaxyBattle>(`${base}/battles/${encodeURIComponent(battleId)}`),
  galaxyDesigner: (base: string) => get<GalaxyDesigner>(`${base}/designer`),
  galaxyCheckDesign: (base: string, body: DesignIn) => post<DesignCheck>(`${base}/designer/check`, body),
  galaxySaveDesign: (base: string, body: DesignIn, id?: string) => id ? request<string>('PUT', `${base}/designer/designs/${encodeURIComponent(id)}`, body) : post<string>(`${base}/designer/designs`, body),
  galaxyImportDesign: (base: string, id: string) => post<string>(`${base}/designer/import/${encodeURIComponent(id)}`, {}),
  demoProductionOrder: (body: ProductionOrder) => post<Production>('/demo/production/orders', body),
  demoProductionPreview: (body: ProductionOrder) => post<ProductionPreview>('/demo/production/preview', body),
  demoCancelProduction: (id: string) => request<Production>('DELETE', `/demo/production/orders/${encodeURIComponent(id)}`),
  production: (gameId: string) => get<Production>(`/games/${encodeURIComponent(gameId)}/production`),
  productionOrder: (gameId: string, body: ProductionOrder) => post<Production>(`/games/${encodeURIComponent(gameId)}/production/orders`, body),
  productionPreview: (gameId: string, body: ProductionOrder) => post<ProductionPreview>(`/games/${encodeURIComponent(gameId)}/production/preview`, body),
  cancelProduction: (gameId: string, id: string) => request<Production>('DELETE', `/games/${encodeURIComponent(gameId)}/production/orders/${encodeURIComponent(id)}`),
  demoCommand: () => get<Command>('/demo/command'),
  demoAssign: (ship_id: string, captain_id: string) => request<Command>('PUT', '/demo/command/assignment', { ship_id, captain_id }),
  demoCaptainName: (captainId: string, name: string) => request<Command>('PUT', `/demo/command/captains/${encodeURIComponent(captainId)}/name`, { name }),
  demoSortCaptains: (system_id: string) => request<Command>('PUT', '/demo/command/sort', { system_id }),
  command: (gameId: string) => get<Command>(`/games/${encodeURIComponent(gameId)}/command`),
  assignCaptain: (gameId: string, ship_id: string, captain_id: string) => request<Command>('PUT', `/games/${encodeURIComponent(gameId)}/command/assignment`, { ship_id, captain_id }),
  captainName: (gameId: string, captainId: string, name: string) => request<Command>('PUT', `/games/${encodeURIComponent(gameId)}/command/captains/${encodeURIComponent(captainId)}/name`, { name }),
  sortCaptains: (gameId: string, system_id: string) => request<Command>('PUT', `/games/${encodeURIComponent(gameId)}/command/sort`, { system_id }),
  demoDiplomacy: () => get<Diplomacy>('/demo/diplomacy'),
  demoIntent: (empireId: string, intent: 'increase' | 'decrease') => request<Diplomacy>('PUT', `/demo/diplomacy/${encodeURIComponent(empireId)}/intent`, { intent }),
  demoCredits: (empireId: string, amount: number) => request<Diplomacy>('PUT', `/demo/diplomacy/${encodeURIComponent(empireId)}/credits`, { amount }),
  diplomacy: (gameId: string) => get<Diplomacy>(`/games/${encodeURIComponent(gameId)}/diplomacy`),
  diplomacyIntent: (gameId: string, empireId: string, intent: 'increase' | 'decrease') => request<Diplomacy>('PUT', `/games/${encodeURIComponent(gameId)}/diplomacy/${encodeURIComponent(empireId)}/intent`, { intent }),
  diplomacyCredits: (gameId: string, empireId: string, amount: number) => request<Diplomacy>('PUT', `/games/${encodeURIComponent(gameId)}/diplomacy/${encodeURIComponent(empireId)}/credits`, { amount }),
  demoMarket: () => get<Market>('/demo/market'),
  demoMarketOrder: (body: MarketOrder) => post<Market>('/demo/market/orders', body),
  demoCancelMarket: (id: string) => request<Market>('DELETE', `/demo/market/orders/${encodeURIComponent(id)}`),
  market: (gameId: string) => get<Market>(`/games/${encodeURIComponent(gameId)}/market`),
  marketOrder: (gameId: string, body: MarketOrder) => post<Market>(`/games/${encodeURIComponent(gameId)}/market/orders`, body),
  cancelMarket: (gameId: string, id: string) => request<Market>('DELETE', `/games/${encodeURIComponent(gameId)}/market/orders/${encodeURIComponent(id)}`),
  demoTrade: (body: TradeRoute) => request<GalaxyMap>('PUT', '/demo/trade', body),
  demoTradePath: (from_system: string, to_system: string) => post<TradePath>('/demo/trade/preview', { from_system, to_system }),
  demoCancelTrade: (id: string) => request<GalaxyMap>('DELETE', `/demo/trade/${encodeURIComponent(id)}`),
  setTrade: (gameId: string, body: TradeRoute) => request<GalaxyMap>('PUT', `/games/${encodeURIComponent(gameId)}/trade`, body),
  tradePath: (gameId: string, from_system: string, to_system: string) => post<TradePath>(`/games/${encodeURIComponent(gameId)}/trade/preview`, { from_system, to_system }),
  cancelTrade: (gameId: string, id: string) => request<GalaxyMap>('DELETE', `/games/${encodeURIComponent(gameId)}/trade/${encodeURIComponent(id)}`),
  demoUnits: () => get<GalaxyUnit[]>('/demo/units'),
  demoMoveUnits: (body: UnitMovement) => request<GalaxyUnit[]>('PUT', '/demo/units/movement', body),
  galaxyUnits: (gameId: string) => get<GalaxyUnit[]>(`/games/${encodeURIComponent(gameId)}/units`),
  previewUnitMovement: (gameId: string, body: UnitMovementPreview) => post<UnitMovementDestination[]>(`/games/${encodeURIComponent(gameId)}/units/movement-preview`, body),
  demoPreviewUnitMovement: (body: UnitMovementPreview) => post<UnitMovementDestination[]>('/demo/units/movement-preview', body),
  moveUnits: (gameId: string, body: UnitMovement) => request<GalaxyUnit[]>('PUT', `/games/${encodeURIComponent(gameId)}/units/movement`, body),
  demoSendMessage: (body: GalaxyMessageIn) => post<GalaxyMessage[]>('/demo/mail', body),
  sendGalaxyMessage: (gameId: string, body: GalaxyMessageIn) => post<GalaxyMessage[]>(`/games/${encodeURIComponent(gameId)}/mail`, body),
  demoMail: () => get<GalaxyMessage[]>('/demo/mail'),
  galaxyMail: (gameId: string) => get<GalaxyMessage[]>(`/games/${encodeURIComponent(gameId)}/mail`),
  demoResearch: () => get<Research>('/demo/research'),
  demoResearchTarget: (target_id: string | null) => request<Research>('PUT', '/demo/research-target', { target_id }),
  demoResearchTargets: (target_ids: string[]) => request<Research>('PUT', '/demo/research-targets', { target_ids }),
  demoSetResearch: (id: string, points: number, signal?: AbortSignal) => request<Research>('PUT', `/demo/research/${encodeURIComponent(id)}`, { points }, signal),
  research: (gameId: string) => get<Research>(`/games/${encodeURIComponent(gameId)}/research`),
  researchTarget: (gameId: string, target_id: string | null) => request<Research>('PUT', `/games/${encodeURIComponent(gameId)}/research-target`, { target_id }),
  researchTargets: (gameId: string, target_ids: string[]) => request<Research>('PUT', `/games/${encodeURIComponent(gameId)}/research-targets`, { target_ids }),
  setResearch: (gameId: string, id: string, points: number, signal?: AbortSignal) => request<Research>('PUT', `/games/${encodeURIComponent(gameId)}/research/${encodeURIComponent(id)}`, { points }, signal),
  demoMap: () => get<GalaxyMap>('/demo/map'),
  demoEndRound: () => post<GalaxyMap>('/demo/end-round'),
  demoReset: () => post<GalaxyMap>('/demo/reset'),
  demoIndustry: (systemId: string, industryId: string, amount: number) => request<GalaxyMap>('PUT', `/demo/systems/${encodeURIComponent(systemId)}/industry/${encodeURIComponent(industryId)}`, { amount }),
  setIndustry: (gameId: string, systemId: string, industryId: string, amount: number) => request<GalaxyMap>('PUT', `/games/${encodeURIComponent(gameId)}/systems/${encodeURIComponent(systemId)}/industry/${encodeURIComponent(industryId)}`, { amount }),
  demoIndustryChange: (systemId: string, industryId: string, amount: number, target_id: string | null) => request<GalaxyMap>('PUT', `/demo/systems/${encodeURIComponent(systemId)}/industry/${encodeURIComponent(industryId)}/change`, { amount, target_id }),
  industryChange: (gameId: string, systemId: string, industryId: string, amount: number, target_id: string | null) => request<GalaxyMap>('PUT', `/games/${encodeURIComponent(gameId)}/systems/${encodeURIComponent(systemId)}/industry/${encodeURIComponent(industryId)}/change`, { amount, target_id }),
  demoCityAllocation: (systemId: string, body: CityAllocation) => request<GalaxyMap>('PUT', `/demo/systems/${encodeURIComponent(systemId)}/city-allocation`, body),
  cityAllocation: (gameId: string, systemId: string, body: CityAllocation) => request<GalaxyMap>('PUT', `/games/${encodeURIComponent(gameId)}/systems/${encodeURIComponent(systemId)}/city-allocation`, body),
  games: () => get<Game[]>('/games'),
  game: (id: string) => get<Game>(`/games/${id}`),
  galaxyMap: (id: string) => get<GalaxyMap>(`/games/${encodeURIComponent(id)}/map`),
  join: (id: string) => post<Game>(`/games/${id}/join`),
  leave: (id: string) => post<Game>(`/games/${id}/leave`),
  ready: (id: string, ready: boolean) => post<Game>(`/games/${id}/ready`, { ready }),

  catalog: () => get<Catalog>('/arena/catalog'),
  designs: () => get<DesignOut[]>('/designs'),
  design: (id: string) => get<DesignOut>(`/designs/${encodeURIComponent(id)}`),
  checkDesign: (b: DesignIn) => post<DesignCheck>('/designs/check', b),
  createDesign: (b: DesignIn) => post<DesignOut>('/designs', b),
  updateDesign: (id: string, b: DesignIn) => request<DesignOut>('PUT', `/designs/${encodeURIComponent(id)}`, b),
  duplicateDesign: (id: string) => post<DesignOut>(`/designs/${encodeURIComponent(id)}/duplicate`),
  deleteDesign: (id: string) => request<void>('DELETE', `/designs/${encodeURIComponent(id)}`),
  exportDesigns: (ids?: string[]) => get<DesignFile>('/designs/export' + (ids?.length ? '?' + ids.map((i) => `ids=${encodeURIComponent(i)}`).join('&') : '')),
  importDesigns: (file: unknown) => post<{ imported: DesignOut[] }>('/designs/import', file),

  arena: (id: string) => get<ArenaState>(`/games/${id}/arena`),
  saveFleet: (id: string, b: FleetIn) => request<FleetOut>('PUT', `/games/${id}/arena/fleet`, b),
  arenaRound: (id: string, round: number) => get<RoundOut>(`/games/${id}/arena/rounds/${round}`),

  admin: {
    status: () => get<AdminStatus>('/admin/status'),
    maps: () => get<MapInfo[]>('/admin/maps'),
    games: () => get<Game[]>('/admin/games'),
    observerEmpires: (id: string) => get<Schemas['ObserverEmpireOut'][]>(`/admin/games/${encodeURIComponent(id)}/observer/empires`),
    observerSnapshot: (id: string, empireId: string) => get<Schemas['ObserverSnapshotOut']>(`/admin/games/${encodeURIComponent(id)}/observer/empires/${encodeURIComponent(empireId)}`),
    createGame: (b: GameCreate) => post<Game>('/admin/games', b),
    start: (id: string) => post<Game>(`/admin/games/${id}/start`),
    end: (id: string) => post<Game>(`/admin/games/${id}/end`),
    forceRound: (id: string) => post<Game>(`/admin/games/${id}/force-round`),
    newCode: (id: string) => post<Schemas['CodeOut']>(`/admin/games/${id}/new-code`),
    deleteGame: (id: string) => request<void>('DELETE', `/admin/games/${id}`),
    accounts: () => get<AdminAccount[]>('/admin/accounts'),
    createAccount: (b: Schemas['AdminAccountIn']) => post<AdminAccount>('/admin/accounts', b),
    updateAccount: (id: string, b: Schemas['AdminAccountUpdate']) => request<AdminAccount>('PATCH', `/admin/accounts/${id}`, b),
  },
};
