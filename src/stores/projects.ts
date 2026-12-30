import { defineStore } from 'pinia'
import { ref } from 'vue'

import { execute, select } from '@/lib/db'
import { upsert, type Conversation, type Project, type ProjectFile } from '@/lib/types'

interface ProjectRow {
  id: string
  name: string
  instructions: string
  workspace_id: string | null
}

interface ProjectFileRow {
  id: string
  project_id: string
  name: string
  content: string
}

export const useProjects = defineStore('projects', () => {
  const projects = ref<Project[]>([])
  const files = ref<ProjectFile[]>([])

  const byId = (id: string | null) => projects.value.find((p) => p.id === id)
  const filesOf = (projectId: string | null) => files.value.filter((f) => f.projectId === projectId)

  /** The folders a chat works in: its project's, or its own. */
  function foldersOf(c: Conversation): string[] {
    const shared = byId(c.projectId)?.folders ?? []
    if (shared.length) return shared
    return c.agent?.root ? [c.agent.root] : []
  }

  async function load() {
    const folders = await select<{ project_id: string; path: string }>(
      'SELECT project_id, path FROM project_folders ORDER BY idx',
    )
    projects.value = (await select<ProjectRow>('SELECT * FROM projects ORDER BY created_at')).map(
      (r) => ({
        id: r.id,
        name: r.name,
        instructions: r.instructions,
        workspaceId: r.workspace_id,
        folders: folders.filter((f) => f.project_id === r.id).map((f) => f.path),
      }),
    )
    files.value = (
      await select<ProjectFileRow>('SELECT * FROM project_files ORDER BY created_at')
    ).map((r) => ({ id: r.id, projectId: r.project_id, name: r.name, content: r.content }))
  }

  async function save(project: Project) {
    await execute(
      `INSERT INTO projects (id, name, instructions, workspace_id, created_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, instructions = excluded.instructions,
         workspace_id = excluded.workspace_id`,
      [project.id, project.name, project.instructions, project.workspaceId, Date.now()],
    )
    upsert(projects.value, project)
  }

  async function setFolders(project: Project, folders: string[]) {
    await execute('DELETE FROM project_folders WHERE project_id = $1', [project.id])
    for (const [idx, path] of folders.entries()) {
      await execute('INSERT INTO project_folders (project_id, path, idx) VALUES ($1, $2, $3)', [
        project.id,
        path,
        idx,
      ])
    }
    upsert(projects.value, { ...project, folders })
  }

  async function remove(id: string) {
    await execute('UPDATE conversations SET project_id = NULL WHERE project_id = $1', [id])
    await execute('DELETE FROM project_files WHERE project_id = $1', [id])
    await execute('DELETE FROM project_folders WHERE project_id = $1', [id])
    await execute('DELETE FROM projects WHERE id = $1', [id])
    projects.value = projects.value.filter((p) => p.id !== id)
    files.value = files.value.filter((f) => f.projectId !== id)
  }

  async function addFile(file: ProjectFile) {
    await execute(
      `INSERT INTO project_files (id, project_id, name, content, created_at) VALUES ($1, $2, $3, $4, $5)`,
      [file.id, file.projectId, file.name, file.content, Date.now()],
    )
    files.value.push(file)
  }

  async function removeFile(id: string) {
    await execute('DELETE FROM project_files WHERE id = $1', [id])
    files.value = files.value.filter((f) => f.id !== id)
  }

  return {
    projects,
    files,
    byId,
    filesOf,
    foldersOf,
    load,
    save,
    setFolders,
    remove,
    addFile,
    removeFile,
  }
})
