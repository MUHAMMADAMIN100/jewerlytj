import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Подменный socket.io: события вызываем руками, как будто их прислал сервер. */
const handlers = new Map<string, (...args: unknown[]) => void>();
const fakeSocket = {
  connected: false,
  on: (event: string, handler: (...args: unknown[]) => void) => void handlers.set(event, handler),
  connect: vi.fn(),
  disconnect: vi.fn(),
};
vi.mock('socket.io-client', () => ({ io: () => fakeSocket }));

const refreshSession = vi.fn(async () => true);
vi.mock('./client', () => ({ refreshSession: () => refreshSession() }));
vi.mock('./tokens', () => ({
  onTokensSaved: () => undefined,
  tokenStorage: { getAccessToken: () => 'token' },
}));

const emit = (event: string, ...args: unknown[]) => handlers.get(event)?.(...args);
/** Обещания refreshSession().then(...) успевают отработать. */
const settle = () => Promise.resolve().then(() => Promise.resolve());

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { location: { origin: 'http://localhost' } });
  refreshSession.mockClear();
  handlers.clear();
  const { connectSocket, disconnectSocket } = await import('./socket');
  disconnectSocket();
  connectSocket();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('сокет и обновление сессии', () => {
  it('сервер принимает и тут же отключает — не больше трёх обновлений, без круга', async () => {
    for (let round = 0; round < 10; round += 1) {
      emit('connect');
      emit('disconnect', 'io server disconnect');
      await settle();
    }
    expect(refreshSession).toHaveBeenCalledTimes(3);
  });

  it('соединение продержалось — после следующего отказа сессия снова обновляется', async () => {
    for (let round = 0; round < 3; round += 1) {
      emit('connect');
      emit('disconnect', 'io server disconnect');
      await settle();
    }
    expect(refreshSession).toHaveBeenCalledTimes(3);

    // Связь наладилась и простояла дольше десяти секунд — например, до
    // истечения токена через полчаса.
    emit('connect');
    vi.advanceTimersByTime(10_000);
    emit('disconnect', 'io server disconnect');
    await settle();
    expect(refreshSession).toHaveBeenCalledTimes(4);
  });

  it('обычный обрыв связи сессию не трогает', async () => {
    emit('connect');
    emit('disconnect', 'transport close');
    await settle();
    expect(refreshSession).not.toHaveBeenCalled();
  });
});
