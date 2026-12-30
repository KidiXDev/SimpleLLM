<script setup lang="ts">
import {
  BookOpenIcon,
  FileTextIcon,
  FolderIcon,
  FolderPlusIcon,
  PaperclipIcon,
  SquarePenIcon,
  Trash2Icon,
} from '@lucide/vue'
import { computed, watch } from 'vue'
import { useRouter } from 'vue-router'

import ChatIcon from '@/components/ChatIcon.vue'
import DeleteConfirmDialog from '@/components/DeleteConfirmDialog.vue'
import PageHeader from '@/components/PageHeader.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useDeleteConfirm } from '@/composables/useDeleteConfirm'
import { useSkills } from '@/composables/useSkills'
import { pickFiles, pickFolder, readTextFile, TEXT_FILE_ACCEPT } from '@/lib/files'
import { reportError } from '@/lib/notify'
import { newId, type Project } from '@/lib/types'
import { folderName, withFolder, withPrimary } from '@/plugins/host/folders'
import { useChats } from '@/stores/chats'
import { usePlugins } from '@/stores/plugins'
import { useProjects } from '@/stores/projects'
import { useSettings } from '@/stores/settings'

const props = defineProps<{ id: string }>()

const router = useRouter()
const chats = useChats()
const projects = useProjects()
const settings = useSettings()
const plugins = usePlugins()

const project = computed(() => projects.byId(props.id))
const files = computed(() => projects.filesOf(props.id))
const projectChats = computed(() => chats.sorted.filter((c) => c.projectId === props.id))

const folderMode = computed(() => plugins.activeModes.find((m) => m.folder))
const skills = useSkills(
  () => folderMode.value?.id,
  () => project.value?.folders ?? null,
)

watch(project, (p) => p || router.replace('/'), { immediate: true })

const deletion = useDeleteConfirm(async (p: Project) => {
  await chats.removeProject(p.id)
  await router.replace('/')
})
const { open: deleteOpen } = deletion

function save(patch: Partial<Project>) {
  if (project.value) projects.save({ ...project.value, ...patch }).catch(reportError)
}

async function addFolder() {
  const path = await pickFolder()
  if (path && project.value) {
    await projects.setFolders(project.value, withFolder(project.value.folders, path))
  }
}

async function makePrimary(path: string) {
  const p = project.value
  if (p) await projects.setFolders(p, withPrimary(p.folders, path))
}

async function removeFolder(path: string) {
  if (!project.value) return
  await projects.setFolders(
    project.value,
    project.value.folders.filter((f) => f !== path),
  )
}

async function addFiles() {
  for (const file of await pickFiles(TEXT_FILE_ACCEPT, true)) {
    try {
      await projects.addFile({
        id: newId(),
        projectId: props.id,
        name: file.name,
        content: await readTextFile(file),
      })
    } catch (e) {
      reportError(e)
    }
  }
}

function newChat() {
  const mode = project.value?.folders.length ? folderMode.value?.id : undefined
  const c = chats.create({ projectId: props.id, ...(mode && { mode }) })
  router.push(`/c/${c.id}`).catch(reportError)
}
</script>

<template>
  <div v-if="project" class="flex h-full min-w-0 flex-col">
    <PageHeader>
      <Input
        :model-value="project.name"
        aria-label="Name"
        class="h-8 max-w-sm border-transparent bg-transparent font-semibold shadow-none hover:border-input focus-visible:border-input"
        @change="save({ name: ($event.target as HTMLInputElement).value.trim() || project.name })"
      />
      <div class="ml-auto flex items-center gap-1">
        <Button size="sm" class="press rounded-lg" @click="newChat">
          <SquarePenIcon /> New chat
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Delete project"
          @click="deletion.action(project).run()"
        >
          <Trash2Icon />
        </Button>
      </div>
    </PageHeader>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 pt-2 pb-12">
        <div v-if="folderMode || project.folders.length" class="flex flex-col gap-2">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-medium">Folders</h2>
            <Button
              size="sm"
              variant="outline"
              class="rounded-lg"
              @click="addFolder().catch(reportError)"
            >
              <FolderPlusIcon /> Add folder
            </Button>
          </div>
          <div v-if="project.folders.length" class="divide-y rounded-2xl border bg-card">
            <div
              v-for="(path, i) in project.folders"
              :key="path"
              class="flex items-center gap-3 px-4 py-2 text-sm"
            >
              <FolderIcon class="size-4 shrink-0 text-muted-foreground" />
              <span class="shrink-0">{{ folderName(path) }}</span>
              <span class="flex-1 truncate font-mono text-xs text-muted-foreground">{{
                path
              }}</span>
              <template v-if="project.folders.length > 1">
                <Badge v-if="i === 0" variant="secondary">Primary</Badge>
                <Button
                  v-else
                  size="xs"
                  variant="ghost"
                  class="text-muted-foreground"
                  :aria-label="`Make ${folderName(path)} primary`"
                  @click="makePrimary(path).catch(reportError)"
                >
                  Make primary
                </Button>
              </template>
              <Button
                size="icon-sm"
                variant="ghost"
                :aria-label="`Remove ${folderName(path)}`"
                @click="removeFolder(path).catch(reportError)"
              >
                <Trash2Icon />
              </Button>
            </div>
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <Label for="project-instructions">Instructions</Label>
          <Textarea
            id="project-instructions"
            class="max-h-80 min-h-28"
            :model-value="project.instructions"
            @change="save({ instructions: ($event.target as HTMLTextAreaElement).value })"
          />
        </div>

        <div v-if="settings.workspaces.length" class="flex items-center justify-between gap-4">
          <Label>Workspace</Label>
          <Select
            :model-value="project.workspaceId ?? 'none'"
            @update:model-value="save({ workspaceId: $event === 'none' ? null : String($event) })"
          >
            <SelectTrigger size="sm" class="w-56"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None</SelectItem>
              <SelectItem v-for="w in settings.workspaces" :key="w.id" :value="w.id">
                {{ w.name }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-medium">Files</h2>
            <Button
              size="sm"
              variant="outline"
              class="rounded-lg"
              @click="addFiles().catch(reportError)"
            >
              <PaperclipIcon /> Add files
            </Button>
          </div>
          <div v-if="files.length" class="divide-y rounded-2xl border bg-card">
            <div v-for="f in files" :key="f.id" class="flex items-center gap-3 px-4 py-2 text-sm">
              <FileTextIcon class="size-4 shrink-0 text-muted-foreground" />
              <span class="flex-1 truncate">{{ f.name }}</span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Remove file"
                @click="projects.removeFile(f.id).catch(reportError)"
              >
                <Trash2Icon />
              </Button>
            </div>
          </div>
        </div>

        <div v-if="skills.length" class="flex flex-col gap-2">
          <h2 class="text-sm font-medium">Skills</h2>
          <div class="max-h-72 divide-y overflow-y-auto rounded-2xl border bg-card">
            <div
              v-for="s in skills"
              :key="s.name"
              :title="s.description"
              class="flex items-center gap-3 px-4 py-2 text-sm"
            >
              <BookOpenIcon class="size-4 shrink-0 text-muted-foreground" />
              <span class="shrink-0">{{ s.name }}</span>
              <span class="truncate text-xs text-muted-foreground">{{ s.description }}</span>
            </div>
          </div>
        </div>

        <div v-if="projectChats.length" class="flex flex-col gap-2">
          <h2 class="text-sm font-medium">Chats</h2>
          <div class="divide-y rounded-2xl border bg-card">
            <RouterLink
              v-for="c in projectChats"
              :key="c.id"
              :to="`/c/${c.id}`"
              class="flex items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-accent"
            >
              <ChatIcon :conversation="c" class="size-4 text-muted-foreground" />
              <span class="truncate">{{ c.title }}</span>
            </RouterLink>
          </div>
        </div>
      </div>
    </div>

    <DeleteConfirmDialog
      v-model:open="deleteOpen"
      :name="project.name"
      @confirm="deletion.confirm().catch(reportError)"
    />
  </div>
</template>
