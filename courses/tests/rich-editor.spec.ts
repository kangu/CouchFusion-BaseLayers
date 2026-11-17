// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import ContentRichTextField from '../../content/app/components/admin/ContentRichTextField.vue';
describe('shared content editor in course forms', () => {
 it('emits the latest formatted text immediately and respects disabled state', async () => {
  const wrapper=mount(ContentRichTextField,{attachTo: document.body, props:{modelValue:'<p>Existing</p>',debounceMs:0,ariaLabel:'Descriere'}});
  await vi.waitFor(()=>expect(wrapper.find('[contenteditable=true]').exists()).toBe(true));
  const toolbar = wrapper.get('[role=toolbar]');
  expect(toolbar.findAll('[role=group]')).toHaveLength(3);
  const bold = toolbar.get('button[aria-label="Bold"]');
  const italic = toolbar.get('button[aria-label="Italic"]');
  expect(toolbar.findAll('button[tabindex="0"]')).toHaveLength(1);
  (bold.element as HTMLElement).focus();
  await bold.trigger('keydown', { key: 'ArrowRight' });
  expect(document.activeElement).toBe(italic.element);
  await italic.trigger('keydown', { key: 'Home' });
  expect(document.activeElement).toBe(bold.element);
  const content=wrapper.findComponent({name:'EditorContent'});
  const editor=content.props('editor');
  editor.commands.setContent('<p><strong>Updated</strong></p>',true);
  expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['<p><strong>Updated</strong></p>']);
  expect(wrapper.get('[role=textbox]').attributes('aria-label')).toBe('Descriere');
  await wrapper.setProps({disabled:true});
  expect(editor.isEditable).toBe(false);
  wrapper.unmount();
 });
});
