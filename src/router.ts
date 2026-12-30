import { createRouter, createWebHashHistory } from 'vue-router'

import ChatPage from './pages/ChatPage.vue'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: ChatPage },
    { path: '/c/:id', component: ChatPage, props: true },
    { path: '/characters', component: () => import('./pages/CharactersPage.vue') },
    { path: '/characters/:id', component: () => import('./pages/CharacterPage.vue'), props: true },
    { path: '/projects/:id', component: () => import('./pages/ProjectPage.vue'), props: true },
    { path: '/plugin/:id', component: () => import('./pages/PluginPage.vue'), props: true },
    {
      path: '/plugin/:plugin/:view',
      component: () => import('./pages/PluginViewPage.vue'),
      props: true,
    },
    { path: '/settings', component: () => import('./pages/SettingsPage.vue') },
  ],
})
