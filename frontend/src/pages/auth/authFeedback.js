export function authFeedback(error, t, form, fallback = 'auth_error') {
    const data = error.response?.data;
    if (data?.code) return t(`auth_${data.code}`, { defaultValue: t(fallback) });
    if (data && form && typeof data === 'object') {
        const fields = Object.entries(data)
            .filter(([name, errors]) => Array.isArray(errors) && name !== 'non_field_errors')
            .map(([name, errors]) => ({ name, errors }));
        if (fields.length) {
            form.setFields(fields);
            return t('auth_check_fields');
        }
    }
    return t(error.response ? fallback : 'auth_network');
}
