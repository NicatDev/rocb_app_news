import { useRef, useState } from 'react';
import { Alert, Button, Form, Input } from 'antd';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { confirmReset, requestReset } from '../../api/account';
import { useAuth } from '../../context/AuthContext';
import AuthLayout from './AuthLayout';
import { authFeedback } from './authFeedback';
import styles from './auth.module.scss';

export function ForgotPassword() {
    const { t } = useTranslation();
    const [sent, setSent] = useState(false);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const submitting = useRef(false);

    async function submit(values) {
        if (submitting.current) return;
        submitting.current = true;
        setBusy(true);
        setError('');
        try {
            await requestReset(values);
            setSent(true);
        } catch (err) {
            setError(authFeedback(err, t));
        } finally {
            submitting.current = false;
            setBusy(false);
        }
    }

    return (
        <AuthLayout title={t(sent ? 'auth_check_email' : 'auth_forgot')}
            description={t(sent ? 'auth_reset_sent' : 'auth_reset_intro')}
            footer={<Link to="/login">{t('auth_back_login')}</Link>}>
            {error && <Alert className={styles.notice} showIcon type="error" title={error} />}
            {sent ? <Button type="link" onClick={() => setSent(false)}>{t('auth_try_other_email')}</Button> :
                <Form layout="vertical" size="large" requiredMark={false} onFinish={submit}>
                    <Form.Item name="email" label={t('email')} rules={[{ required: true, type: 'email' }]}>
                        <Input type="email" autoComplete="email" maxLength={254} />
                    </Form.Item>
                    <Button className={styles.action} type="primary" htmlType="submit" block loading={busy}>{t('auth_send_reset')}</Button>
                </Form>}
        </AuthLayout>
    );
}

export function ResetPassword() {
    const { t } = useTranslation();
    const { hash } = useLocation();
    const navigate = useNavigate();
    const { logout } = useAuth();
    const [form] = Form.useForm();
    const [error, setError] = useState('');
    const [invalid, setInvalid] = useState(false);
    const [busy, setBusy] = useState(false);
    const submitting = useRef(false);
    const params = new URLSearchParams(hash.slice(1));
    const uid = params.get('uid');
    const token = params.get('token');
    const badLink = invalid || !uid || !token;

    async function submit(values) {
        if (submitting.current) return;
        submitting.current = true;
        setBusy(true);
        setError('');
        try {
            await confirmReset({ uid, token, ...values });
            logout({ silent: true });
            navigate('/login', { replace: true, state: { notice: 'auth_reset_complete' } });
        } catch (err) {
            if (err.response?.data?.code === 'invalid_reset') setInvalid(true);
            else setError(authFeedback(err, t, form));
        } finally {
            submitting.current = false;
            setBusy(false);
        }
    }

    return (
        <AuthLayout title={t(badLink ? 'auth_invalid_reset' : 'auth_choose_password')}
            description={badLink ? t('auth_new_reset_link') : undefined}
            footer={<Link to={badLink ? '/forgot-password' : '/login'}>{t(badLink ? 'auth_send_reset' : 'auth_back_login')}</Link>}>
            {error && <Alert className={styles.notice} showIcon type="error" title={error} />}
            {!badLink && <Form form={form} layout="vertical" size="large" requiredMark={false} onFinish={submit}>
                <Form.Item name="password" label={t('new_password')} rules={[{ required: true, min: 8 }]}>
                    <Input.Password autoComplete="new-password" maxLength={128} />
                </Form.Item>
                <Form.Item name="confirm_password" label={t('confirm_password')} dependencies={['password']}
                    rules={[{ required: true }, ({ getFieldValue }) => ({
                        validator: (_, value) => !value || getFieldValue('password') === value
                            ? Promise.resolve() : Promise.reject(new Error(t('passwords_do_not_match'))),
                    })]}>
                    <Input.Password autoComplete="new-password" maxLength={128} />
                </Form.Item>
                <Button className={styles.action} type="primary" htmlType="submit" block loading={busy}>{t('save_password')}</Button>
            </Form>}
        </AuthLayout>
    );
}
