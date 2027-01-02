import { shallowRef } from 'vue';

export const question = shallowRef(null);

function ask(options) {
  if (question.value) return Promise.resolve(null);
  return new Promise((resolve) => {
    question.value = {
      ...options,
      finish(value) {
        question.value = null;
        resolve(value);
      },
    };
  });
}

export function confirmAction(
  message,
  action = 'common.delete',
  danger = true,
) {
  return ask({ message, action, danger });
}

export function requestText(message, action, validate, options = {}) {
  return ask({ message, action, validate, ...options });
}
