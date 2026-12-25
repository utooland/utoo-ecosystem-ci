import { useCallback, useState } from 'react';

import type { Status } from '@/types/todo';

export function useDragDrop(onMove: (id: string, status: Status) => void) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overColumn, setOverColumn] = useState<Status | null>(null);

  const handleDragStart = useCallback((id: string) => {
    setDraggingId(id);
  }, []);

  const handleDragEnd = useCallback(() => {
    setDraggingId(null);
    setOverColumn(null);
  }, []);

  const handleDragLeave = useCallback(() => {
    setOverColumn(null);
  }, []);

  const handleDragOver = useCallback((status: Status) => {
    setOverColumn(status);
  }, []);

  const handleDrop = useCallback(
    (status: Status) => {
      const idToMove = draggingId;
      setDraggingId(null);
      setOverColumn(null);
      if (idToMove) {
        onMove(idToMove, status);
      }
    },
    [draggingId, onMove]
  );

  return {
    draggingId,
    overColumn,
    handleDragStart,
    handleDragEnd,
    handleDragLeave,
    handleDragOver,
    handleDrop,
  };
}

export type UseDragDropReturn = ReturnType<typeof useDragDrop>;
