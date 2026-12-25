import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { COLUMN_CONFIG, type Status, type Task } from '@/types/todo';

import { TaskCard } from './TaskCard';

interface KanbanColumnProps {
  status: Status;
  tasks: Task[];
  overColumn: Status | null;
  draggingId: string | null;
  onEditTask: (task: Task) => void;
  onDeleteTask: (id: string) => void;
  onAddTask: (status: Status) => void;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
  onDragLeave: () => void;
  onDragOver: (status: Status) => void;
  onDrop: (status: Status) => void;
}

export function KanbanColumn({
  status,
  tasks,
  overColumn,
  draggingId,
  onEditTask,
  onDeleteTask,
  onAddTask,
  onDragStart,
  onDragEnd,
  onDragLeave,
  onDragOver,
  onDrop,
}: KanbanColumnProps) {
  const config = COLUMN_CONFIG[status];
  const isOver = overColumn === status;

  return (
    <div
      className={cn(
        'flex flex-col rounded-xl border bg-gray-50 transition-colors',
        isOver && 'border-blue-300 bg-blue-50'
      )}
      onDragLeave={onDragLeave}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver(status);
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(status);
      }}
    >
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <span className={cn('h-2.5 w-2.5 rounded-full', config.className)} />
          <span className="font-semibold text-gray-700">{config.label}</span>
          <span className="rounded-full bg-gray-200 px-2 py-0.5 text-xs text-gray-600">
            {tasks.length}
          </span>
        </div>
      </div>

      <div className="flex min-h-32 flex-1 flex-col gap-3 p-3">
        {tasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            isDragging={task.id === draggingId}
            onEdit={onEditTask}
            onDelete={onDeleteTask}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        ))}
      </div>

      <div className="p-3 pt-0">
        <Button
          variant="ghost"
          className="w-full justify-start gap-2 text-gray-500 hover:text-gray-900"
          onClick={() => onAddTask(status)}
        >
          <Plus className="h-4 w-4" />
          Add Task ({config.label})
        </Button>
      </div>
    </div>
  );
}
