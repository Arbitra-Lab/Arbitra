import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Home } from 'lucide-react';
import { PreviewImage } from '@/components/ui/PreviewImage';

describe('PreviewImage', () => {
  it('lazy-loads the image', () => {
    render(<PreviewImage src="/flat.jpg" alt="Flat" fallbackIcon={Home} />);

    const image = screen.getByRole('img', { name: 'Flat' });
    expect(image).toHaveAttribute('src', '/flat.jpg');
    expect(image).toHaveAttribute('loading', 'lazy');
  });

  it.each([undefined, null, '', '   '])(
    'shows the fallback without requesting an image when src is %j',
    (src) => {
      render(<PreviewImage src={src} alt="Flat" fallbackIcon={Home} />);

      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      expect(
        screen.getByLabelText('Flat - Image unavailable'),
      ).toBeInTheDocument();
    },
  );

  it('swaps to the fallback when the image fails to load', () => {
    render(<PreviewImage src="/missing.jpg" alt="Flat" fallbackIcon={Home} />);

    fireEvent.error(screen.getByRole('img', { name: 'Flat' }));

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(
      screen.getByLabelText('Flat - Image unavailable'),
    ).toBeInTheDocument();
  });
});
