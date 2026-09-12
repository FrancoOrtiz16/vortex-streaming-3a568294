import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ReviewsModerationSection } from './ReviewsModerationSection';

const mockSelect = vi.fn();
const mockEq = vi.fn();
const mockUpdate = vi.fn();
const mockDelete = vi.fn();
const mockOrder = vi.fn();
const mockIn = vi.fn();

vi.mock('@/integrations/supabase/client', () => {
  // El canal de tiempo real (useRealtimeRefresh) también se monta en esta
  // sección, así que el mock necesita channel/removeChannel.
  const channel = {
    on: vi.fn(() => channel),
    subscribe: vi.fn(() => channel),
  };
  return {
    supabase: {
      from: vi.fn(() => ({
        select: mockSelect,
        update: mockUpdate,
        delete: mockDelete,
        eq: mockEq,
        order: mockOrder,
        in: mockIn,
      })),
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
    },
  };
});

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('ReviewsModerationSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReturnValue({ data: [], error: null });
    mockOrder.mockReturnValue({ data: [], error: null });
    mockIn.mockReturnValue({ data: [], error: null });
    mockUpdate.mockReturnValue({ error: null });
    mockDelete.mockReturnValue({ error: null });
    mockEq.mockReturnValue({ error: null });
  });

  it('renders an empty state when there are no reviews', async () => {
    render(<ReviewsModerationSection />);

    await waitFor(() => {
      expect(screen.getByText(/No hay reseñas en esta categoría/i)).toBeInTheDocument();
    });
  });
});
