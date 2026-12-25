import { Link } from '@evjs/client';
import { ArrowRight, Layers } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';

export default function HomePage() {
  const [count, setCount] = useState(0);

  return (
    <main className="space-y-6">
      <header className="space-y-2">
        <Badge variant="secondary">EVJS 0.2</Badge>
        <h1 className="text-3xl font-bold tracking-tight">EVJS Web Fixture</h1>
        <p className="text-muted-foreground">
          Standalone CSR application using hash routing, Tailwind CSS, and Radix UI primitives.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Layers className="h-5 w-5" />
            Interactive State
          </CardTitle>
          <CardDescription>
            Increment the counter or open the dialog before triggering a hot update.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button onClick={() => setCount((value) => value + 1)}>Count: {count}</Button>

          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open Dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>EVJS Dialog Title</DialogTitle>
                <DialogDescription>
                  This dialog stays open when Fast Refresh applies a component edit.
                </DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>
        </CardContent>
        <CardFooter>
          <Button asChild variant="link" className="px-0">
            <Link to="/gallery">
              Open Component Gallery
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
