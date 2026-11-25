<script setup lang="ts">
import { ref } from 'vue'

definePageMeta({ layout: 'admin-workspace', middleware: ['auth', 'role-auth'], authAllowedRoles: ['admin'] })
useHead({ title: 'Cloudflare sign-in' })

interface Mapping { email: string; username: string }
const endpoint = '/api/admin/cloudflare-access'
const { data, error, refresh } = await useFetch<{ usernames: string[]; mappings: Mapping[] }>(endpoint)
const email = ref('')
const username = ref('')
const busy = ref(false)
const message = ref('')
const editing = ref(false)

function edit(mapping?: Mapping) {
  email.value = mapping?.email || ''
  username.value = mapping?.username || ''
  editing.value = !!mapping
  message.value = ''
}

async function save(address: string, account: string | null) {
  if (busy.value) return
  if (account === null && !window.confirm('Remove the sign-in link for ' + address + '?')) return
  busy.value = true
  message.value = ''
  try {
    await $fetch(endpoint, { method: 'PUT', headers: { 'x-couchfusion-mapping': '1' }, body: { email: address, username: account } })
    edit()
    message.value = account === null ? 'Link removed.' : 'Link saved.'
    await refresh()
  } catch (cause: any) {
    message.value = cause.data?.statusMessage || 'Could not save this change.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="access-panel">
    <header class="content-admin-pages__header">
      <h1 class="content-admin-pages__title">Cloudflare sign-in</h1>
    </header>
    <p v-if="error" class="pages-error" role="alert">Sign-in mappings are unavailable for this account or site.</p>
    <template v-else-if="data">
      <p class="pages-summary">Link a verified Cloudflare email to the account it should open.</p>
      <form @submit.prevent="save(email, username)">
        <label class="pages-field">
          <span>Email address</span>
          <input v-model.trim="email" type="email" required :readonly="editing" />
        </label>
        <label class="pages-field">
          <span>CouchFusion username</span>
          <select v-model="username" required>
            <option disabled value="">Choose an account</option>
            <option v-for="name in data.usernames" :key="name">{{ name }}</option>
          </select>
        </label>
        <button class="pages-button pages-button--primary" :disabled="busy">{{ editing ? 'Save changes' : 'Save link' }}</button>
        <button v-if="editing" class="pages-button" type="button" @click="edit()">Cancel</button>
      </form>
      <p v-if="message" class="pages-summary" role="status">{{ message }}</p>
      <div v-if="data.mappings.length" class="pages-table-wrap">
        <table class="pages-table" aria-label="Cloudflare email mappings">
          <thead><tr><th scope="col">Email address</th><th scope="col">Username</th><th scope="col">Actions</th></tr></thead>
          <tbody>
            <tr v-for="row in data.mappings" :key="row.email">
              <td>{{ row.email }}</td>
              <td>{{ row.username }}</td>
              <td class="row-actions">
                <button class="row-action-button" :disabled="busy" @click="edit(row)">Edit</button>
                <button class="row-action-button row-action-button--danger" :disabled="busy" @click="save(row.email, null)">Remove</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="pages-summary">No emails linked yet.</p>
    </template>
  </section>
</template>

<style scoped>
.access-panel { display: grid; gap: 1rem; min-width: 0; }
.pages-summary { font-size: .88rem; }
form, .pages-field { display: flex; flex-wrap: wrap; align-items: center; gap: .75rem; }
.pages-field { gap: .35rem; }
.pages-field span { font-size: .75rem; }
input, select, .pages-button, .row-action-button { border: 1px solid #cbd5e1; border-radius: .45rem; font-size: .85rem; }
input, select { max-width: 100%; padding: .45rem .55rem; }
.pages-button { padding: .45rem .75rem; }
.row-action-button { padding: .3rem .55rem; font-size: .78rem; }
button:disabled { opacity: .6; cursor: not-allowed; }
.pages-table-wrap { overflow-x: auto; min-width: 0; border: 1px solid #e2e8f0; border-radius: .65rem; }
.pages-table { width: 100%; border-collapse: collapse; }
th, td { padding: .7rem .75rem; border-bottom: 1px solid #e2e8f0; text-align: left; }
th { text-transform: uppercase; font-size: .78rem; }
@media (max-width: 40rem) {
  .pages-field { display: grid; width: 100%; }
}
</style>
