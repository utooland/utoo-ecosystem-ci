import type { Status, Task } from '@/types/todo';

import type { UseDragDropReturn } from './hooks/useDragDrop';

import { KanbanColumn } from './KanbanColumn';

const COLUMNS = ['todo', 'in_progress', 'done'] as const satisfies Status[];

interface KanbanBoardProps {
  filteredTasks: Task[];
  dragDrop: UseDragDropReturn;
  onEditTask: (task: Task) => void;
  onDeleteTask: (id: string) => void;
  onAddTask: (status: Status) => void;
}

export function KanbanBoard({
  filteredTasks,
  dragDrop,
  onEditTask,
  onDeleteTask,
  onAddTask,
}: KanbanBoardProps) {
  const {
    draggingId,
    overColumn,
    handleDragStart,
    handleDragEnd,
    handleDragLeave,
    handleDragOver,
    handleDrop,
  } = dragDrop;

  return (
    <div className="grid grid-cols-3 gap-4">
      {COLUMNS.map((status) => (
        <KanbanColumn
          key={status}
          status={status}
          tasks={filteredTasks.filter((t) => t.status === status)}
          overColumn={overColumn}
          draggingId={draggingId}
          onEditTask={onEditTask}
          onDragLeave={handleDragLeave}
          onDeleteTask={onDeleteTask}
          onAddTask={onAddTask}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        />
      ))}
    </div>
  );
}
