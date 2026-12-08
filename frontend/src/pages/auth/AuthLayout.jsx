import { LeftOutlined } from '@ant-design/icons';
import { Button, Card } from 'antd';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import styles from './auth.module.scss';

export default function AuthLayout({ title, description, wide, children, footer }) {
    const { t, i18n } = useTranslation();
    return (
        <main className={styles.page}>
            <header className={styles.toolbar}>
                <Link to="/" className={styles.back}><LeftOutlined /> {t('auth_back')}</Link>
                <nav className={styles.languages} aria-label={t('auth_language')}>
                    {['en', 'ru', 'az'].map(language => (
                        <Button key={language} type={i18n.resolvedLanguage === language ? 'primary' : 'text'}
                            aria-pressed={i18n.resolvedLanguage === language}
                            onClick={() => i18n.changeLanguage(language)}>
                            {language.toUpperCase()}
                        </Button>
                    ))}
                </nav>
            </header>
            <Card className={`${styles.card} ${wide ? styles.wide : ''}`}>
                <header className={styles.heading}>
                    <img src="/logo2.png" alt="ROCB Europe" width="112" height="56" />
                    <h1>{title}</h1>
                    {description && <p>{description}</p>}
                </header>
                {children}
                {footer && <footer className={styles.footer}>{footer}</footer>}
            </Card>
        </main>
    );
}
