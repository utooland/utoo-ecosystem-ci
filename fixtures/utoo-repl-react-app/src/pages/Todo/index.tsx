import { useState } from 'react';

import type { FilterConfig, Status, Task } from '@/types/todo';

import { useDragDrop } from './hooks/useDragDrop';
import { useTasks } from './hooks/useTasks';
import { KanbanBoard } from './KanbanBoard';
import { TaskFilterBar } from './TaskFilterBar';
import { TaskFormSheet } from './TaskFormSheet';

const DEFAULT_FILTER: FilterConfig = { search: '', tags: [] };

export default function TodoPage() {
  const { tasks, addTask, updateTask, deleteTask, moveTask, filterTasks, allTags } = useTasks();
  const dragDrop = useDragDrop(moveTask);

  const [filterConfig, setFilterConfig] = useState<FilterConfig>(DEFAULT_FILTER);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [initialStatus, setInitialStatus] = useState<Status>('todo');

  const filteredTasks = filterTasks(filterConfig);

  const handleAddTask = (status: Status) => {
    setEditingTask(null);
    setInitialStatus(status);
    setSheetOpen(true);
  };

  const handleEditTask = (task: Task) => {
    setEditingTask(task);
    setSheetOpen(true);
  };

  const handleSheetSubmit = (data: Omit<Task, 'id' | 'createdAt'>) => {
    if (editingTask) {
      updateTask(editingTask.id, data);
    } else {
      addTask(data);
    }
  };

  return (
    <div className="min-h-screen bg-gray-100 p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Task Board</h1>
          <p className="text-sm text-gray-500">Total tasks: {tasks.length}</p>
        </div>

        <TaskFilterBar filterConfig={filterConfig} allTags={allTags} onChange={setFilterConfig} />

        <KanbanBoard
          filteredTasks={filteredTasks}
          dragDrop={dragDrop}
          onEditTask={handleEditTask}
          onDeleteTask={deleteTask}
          onAddTask={handleAddTask}
        />
      </div>

      <TaskFormSheet
        key={editingTask?.id ?? 'new'}
        open={sheetOpen}
        onOpenChange={(open) => {
          setSheetOpen(open);
          if (!open) setEditingTask(null);
        }}
        initialStatus={initialStatus}
        editingTask={editingTask}
        onSubmit={handleSheetSubmit}
      />
    </div>
  );
}
