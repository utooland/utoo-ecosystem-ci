import { format, isPast, parseISO } from 'date-fns';
import { CalendarIcon, Pencil, Trash2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { PRIORITY_CONFIG, type Task } from '@/types/todo';

interface TaskCardProps {
  task: Task;
  isDragging: boolean;
  onEdit: (task: Task) => void;
  onDelete: (id: string) => void;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
}

export function TaskCard({
  task,
  isDragging,
  onEdit,
  onDelete,
  onDragStart,
  onDragEnd,
}: TaskCardProps) {
  const priorityCfg = PRIORITY_CONFIG[task.priority];
  const isOverdue = task.dueDate ? isPast(parseISO(task.dueDate)) && task.status !== 'done' : false;

  return (
    <div
      draggable
      onDragStart={() => onDragStart(task.id)}
      onDragEnd={() => onDragEnd()}
      className={cn(
        'group relative cursor-grab rounded-lg border bg-white p-4 shadow-sm transition-shadow hover:shadow-md active:cursor-grabbing',
        isDragging && 'rotate-1 opacity-50 shadow-lg'
      )}
    >
      <div className="absolute right-2 top-2 hidden gap-1 group-hover:flex">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={() => onEdit(task)}
          aria-label="Edit task"
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-destructive hover:text-destructive"
          onClick={() => onDelete(task.id)}
          aria-label="Delete task"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="mb-2 flex items-start gap-2 pr-14">
        <span
          aria-label={`Priority: ${priorityCfg.label}`}
          className={cn(
            'mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
            priorityCfg.className
          )}
        >
          {priorityCfg.label}
        </span>
        <p className="font-semibold leading-snug text-gray-900">{task.title}</p>
      </div>

      {task.description && (
        <p className="mb-2 line-clamp-2 text-sm text-gray-500">{task.description}</p>
      )}

      {task.tags.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {task.tags.map((tag) => (
            <Badge key={tag} variant="secondary" className="text-xs">
              {tag}
            </Badge>
          ))}
        </div>
      )}

      {task.dueDate && (
        <div
          className={cn(
            'flex items-center gap-1 text-xs',
            isOverdue ? 'font-medium text-red-600' : 'text-gray-400'
          )}
        >
          <CalendarIcon className="h-3 w-3" />
          {format(parseISO(task.dueDate), 'yyyy-MM-dd')}
          {isOverdue && ' (Overdue)'}
        </div>
      )}
    </div>
  );
}
