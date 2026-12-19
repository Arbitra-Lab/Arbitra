import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VirtualList } from '@/components/ui/VirtualList';

const items = Array.from({ length: 100 }, (_, i) => `Item ${i}`);

function renderList() {
  const { container } = render(
    <VirtualList
      items={items}
      itemHeight={50}
      containerHeight={200}
      renderItem={(item) => <div key={item}>{item}</div>}
    />,
  );
  return container.firstChild as HTMLDivElement;
}

// Windowing keeps render cost tied to the viewport, not to the list length (#619).
describe('VirtualList', () => {
  it('mounts only the visible window plus overscan', () => {
    renderList();

    expect(screen.getAllByText(/^Item \d+$/)).toHaveLength(8);
    expect(screen.getByText('Item 0')).toBeInTheDocument();
    expect(screen.getByText('Item 7')).toBeInTheDocument();
    expect(screen.queryByText('Item 8')).not.toBeInTheDocument();
  });

  it('moves the window on scroll and unmounts rows left behind', () => {
    const list = renderList();

    fireEvent.scroll(list, { target: { scrollTop: 500 } });

    expect(screen.getAllByText(/^Item \d+$/)).toHaveLength(8);
    expect(screen.getByText('Item 8')).toBeInTheDocument();
    expect(screen.getByText('Item 15')).toBeInTheDocument();
    expect(screen.queryByText('Item 0')).not.toBeInTheDocument();
  });

  it('stops at the last item while keeping the full scroll height', () => {
    const list = renderList();

    fireEvent.scroll(list, { target: { scrollTop: 4800 } });

    expect(screen.getAllByText(/^Item \d+$/)).toHaveLength(6);
    expect(screen.getByText('Item 99')).toBeInTheDocument();
    expect(list.firstChild).toHaveStyle({ height: '5000px' });
  });
});
