'use client'

import type { TaskStatus } from '@/types/task'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CheckCircle, Clock, AlertCircle, Users } from 'lucide-react'

interface TaskStatsProps {
  tasks?: Array<{
    id: string
    status: TaskStatus
    dueDate: Date
  }>
  stats?: {
    total: number
    completed: number
    inProgress: number
    overdue: number
  }
}

export function TaskStats({ tasks, stats }: TaskStatsProps) {
  const defaultStats = {
    total: 0,
    completed: 0,
    inProgress: 0,
    overdue: 0
  }

  // Calculate stats from tasks if provided, otherwise use provided stats
  const taskStats = tasks ? {
    total: tasks.length,
    completed: tasks.filter(task => task.status === 'completed').length,
    inProgress: tasks.filter(task => 
      task.status === 'accepted' || task.status === 'in_progress'
    ).length,
    overdue: tasks.filter(task => 
      task.status !== 'completed' && task.status !== 'cancelled' &&
      new Date(task.dueDate) < new Date()
    ).length
  } : (stats || defaultStats)

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">Total Tasks</CardTitle>
          <Users className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{taskStats.total}</div>
          <p className="text-xs text-muted-foreground">All assigned tasks</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">Completed</CardTitle>
          <CheckCircle className="h-4 w-4 text-green-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-green-600">{taskStats.completed}</div>
          <p className="text-xs text-muted-foreground">
            {taskStats.total > 0 ? Math.round((taskStats.completed / taskStats.total) * 100) : 0}% completion rate
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">In Progress</CardTitle>
          <Clock className="h-4 w-4 text-blue-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-blue-600">{taskStats.inProgress}</div>
          <p className="text-xs text-muted-foreground">Currently active</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium">Overdue</CardTitle>
          <AlertCircle className="h-4 w-4 text-red-500" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-red-600">{taskStats.overdue}</div>
          <p className="text-xs text-muted-foreground">
            {taskStats.overdue > 0 ? (
              <Badge variant="destructive" className="text-xs">
                Needs attention
              </Badge>
            ) : (
              <span className="text-green-600">On track</span>
            )}
          </p>
        </CardContent>
      </Card>
    </div>
  )
} 