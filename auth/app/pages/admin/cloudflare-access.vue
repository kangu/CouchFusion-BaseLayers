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
    <h1>Cloudflare sign-in</h1>
    <p v-if="error" role="alert">Sign-in mappings are unavailable for this account or site.</p>
    <template v-else-if="data">
      <p>Link a verified Cloudflare email to the account it should open.</p>
      <form @submit.prevent="save(email, username)">
        <label>Email address<input v-model.trim="email" type="email" required :readonly="editing" /></label>
        <label>CouchFusion username<select v-model="username" required>
          <option disabled value="">Choose an account</option>
          <option v-for="name in data.usernames" :key="name">{{ name }}</option>
        </select></label>
        <button :disabled="busy">{{ editing ? 'Save changes' : 'Save link' }}</button>
        <button v-if="editing" type="button" @click="edit()">Cancel</button>
      </form>
      <p role="status">{{ message }}</p>
      <table v-if="data.mappings.length">
        <thead><tr><th>Email address</th><th>Username</th><th>Actions</th></tr></thead>
        <tbody><tr v-for="row in data.mappings" :key="row.email">
          <td>{{ row.email }}</td><td>{{ row.username }}</td>
          <td><button :disabled="busy" @click="edit(row)">Edit</button>
          <button :disabled="busy" @click="save(row.email, null)">Remove</button></td>
        </tr></tbody>
      </table>
      <p v-else>No emails linked yet.</p>
    </template>
  </section>
</template>

<style scoped>
.access-panel { max-width: 58rem; padding: clamp(1rem, 3vw, 2.5rem); overflow-x: auto; }
h1 { font-size: 1.65rem; font-weight: 650; }
p { margin: .75rem 0; }
form { display: flex; flex-wrap: wrap; gap: .8rem; align-items: end; margin: 1.5rem 0; }
label { display: grid; gap: .3rem; }
input, select, button { border: 1px solid #aaa; border-radius: .3rem; padding: .45rem .7rem; background: transparent; color: inherit; }
button { cursor: pointer; }
button:disabled { opacity: .55; }
table { border-collapse: collapse; width: 100%; text-align: left; }
td, th { padding: .65rem .4rem; border-bottom: 1px solid #aaa; }
td button + button { margin-left: .35rem; }
</style>
