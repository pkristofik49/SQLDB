<script setup>
import { computed } from 'vue';
import Icon from './AppIcon.vue';
import SchemaObjects from './SchemaObjects.vue';
import OtherSchemas from './OtherSchemas.vue';
import { accountLogin } from '../connection-tree';
import { buildObjectTree } from '../explorer';
import { t, locale, messageText } from '../preferences';

const props = defineProps({
  state: Object,
  search: String,
  selected: Object,
  disabled: Boolean,
});
const emit = defineEmits(['select', 'retry', 'error']);
const profile = computed(() => props.state.profile);
const label = computed(() => {
  const account = profile.value;
  const login = accountLogin(account);
  if (!login) return account.userLabel || account.name;
  if (account.userLabel && !account.proxySchema && account.userLabel !== login)
    return `${login} · ${account.userLabel}`;
  return login;
});
const tree = computed(() =>
  buildObjectTree(props.state.objects, {
    databaseType: profile.value.type,
    search: props.search,
    locale: locale.value,
  }),
);
function toggle(set, key) {
  if (set.has(key)) set.delete(key);
  else set.add(key);
}
</script>

<template>
  <section
    class="explorer-account"
    :data-account-id="profile.id"
  >
    <button
      class="schema-heading account-heading"
      :aria-expanded="!state.collapsed"
      :title="profile.name"
      @click="state.collapsed = !state.collapsed"
    >
      <Icon
        :name="state.collapsed ? 'ChevronRight' : 'ChevronDown'"
        :size="13"
      />
      <Icon
        :name="profile.proxySchema ? 'Layers' : 'KeyRound'"
        :size="14"
      />
      <strong>{{ label }}</strong>
      <Icon
        v-if="state.exploring"
        name="LoaderCircle"
        class="spinning"
        :size="13"
      />
    </button>
    <div
      v-if="!state.collapsed"
      class="account-schemas"
    >
      <div
        v-if="state.catalogError"
        class="schema-message error-text"
        role="alert"
      >
        {{ messageText(state.catalogError) }}
        <button
          class="button subtle compact"
          :disabled="disabled"
          @click="emit('retry')"
        >
          {{ t('common.retry') }}
        </button>
      </div>
      <p
        v-else-if="!state.loaded"
        class="schema-message"
        role="status"
      >
        {{ t('explorer.loading') }}
      </p>
      <template v-else>
        <div
          v-for="schema in tree"
          :key="schema.name"
          class="schema-group"
        >
          <button
            class="schema-heading"
            :aria-expanded="!state.closedSchemas.has(schema.name)"
            @click="toggle(state.closedSchemas, schema.name)"
          >
            <Icon
              :name="
                state.closedSchemas.has(schema.name)
                  ? 'ChevronRight'
                  : 'ChevronDown'
              "
              :size="13"
            />
            <Icon
              name="Database"
              :size="14"
            />
            <strong>{{ schema.name }}</strong>
            <span>{{ t('explorer.schema') }}</span>
          </button>
          <SchemaObjects
            v-if="!state.closedSchemas.has(schema.name)"
            :schema="schema"
            :closed-groups="state.closedGroups"
            :selected="selected"
            :disabled="disabled"
            @toggle-group="toggle(state.closedGroups, $event)"
            @select="emit('select', $event)"
          />
        </div>
        <p
          v-if="!tree.length"
          class="schema-message"
        >
          {{ search ? t('explorer.noMatches') : t('explorer.noObjects') }}
        </p>
        <OtherSchemas
          v-if="profile.type !== 'sqlite'"
          :cache="state.otherSchemas"
          :session-id="state.sessionId"
          :database-type="profile.type"
          :search="search"
          :selected="selected"
          :disabled="disabled"
          @select="emit('select', $event)"
          @error="(error, session) => emit('error', error, session)"
        />
      </template>
    </div>
  </section>
</template>
