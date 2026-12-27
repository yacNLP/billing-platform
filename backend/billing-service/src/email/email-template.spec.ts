import { invitationEmail } from './account-emails';
import { renderEmail } from './email-template';

describe('Email template', () => {
  it('escapes what a user typed', () => {
    const { html } = renderEmail({
      locale: 'fr',
      sender: '<script>alert(1)</script>',
      title: 'A & B',
      paragraphs: ['<img src=x onerror=alert(1)>', `l'été "ouvert"`],
      action: { label: 'Ouvrir', url: 'https://app.example/?a="><b>' },
    });

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('"><b>');
    expect(html).toContain('A &amp; B');
    expect(html).toContain('l&#39;été &quot;ouvert&quot;');
  });

  it('has the link in the text version too, in the language of the user', () => {
    const invitation = {
      companyName: 'Acme',
      role: 'USER',
      url: 'https://app.example/accept?token=abc',
      days: 7,
    } as const;
    const french = invitationEmail('fr', invitation);
    const english = invitationEmail('en', invitation);

    expect(french.subject).toBe('Acme vous invite sur RevenueOps');
    expect(french.text).toContain(invitation.url);
    expect(french.html).toContain('<html lang="fr">');
    expect(english.subject).toBe('Acme invites you to RevenueOps');
    expect(english.html).toContain('<html lang="en">');
  });
});
