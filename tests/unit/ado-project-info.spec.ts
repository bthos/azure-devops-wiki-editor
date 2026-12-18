// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setWindowLocation } from '../helpers/mock-location';
import { fetchAdoWorkItemPreview } from '../../src/editor/wiki-work-item-wit-api';
import { buildAdoWorkItemEditHref, getAdoProjectInfoFromUrl, getWikiInfoFromUrl } from '../../src/ado-wiki-api';

const WIKI = 'https://dev.azure.com/my%20org/proj/_wiki/wikis/W/1/Page';
const FILES = 'https://dev.azure.com/org/Proj%20X/_git/repo?path=/README.md&version=GBmain';

afterEach(() => setWindowLocation('https://dev.azure.com/'));

describe('getAdoProjectInfoFromUrl (org/project for wiki and Files)', () => {
    it('reads org and project from a Files URL', () => {
        setWindowLocation(FILES);
        expect(getAdoProjectInfoFromUrl()).toEqual({ org: 'org', projectId: 'Proj X' });
    });

    it('reads org and project from a wiki URL', () => {
        setWindowLocation(WIKI);
        expect(getAdoProjectInfoFromUrl()).toEqual({ org: 'my org', projectId: 'proj' });
    });

    it('is null elsewhere', () => {
        setWindowLocation('https://dev.azure.com/org/proj/_boards/board/t/Team/Stories');
        expect(getAdoProjectInfoFromUrl()).toBeNull();
    });
});

describe('Files context degrades without wiki info (AC7)', () => {
    it('getWikiInfoFromUrl stays null on a Files page, so no wiki-only API is built', () => {
        setWindowLocation(FILES);
        expect(getWikiInfoFromUrl()).toBeNull();
    });

    it('work item chips still link to the work item on a Files page', () => {
        setWindowLocation(FILES);
        expect(buildAdoWorkItemEditHref('123')).toBe('https://dev.azure.com/org/Proj%20X/_workitems/edit/123');
    });

    it('work item links on wiki pages are unchanged (AC8)', () => {
        setWindowLocation(WIKI);
        expect(buildAdoWorkItemEditHref('123')).toBe('https://dev.azure.com/my%20org/proj/_workitems/edit/123');
    });

    it('work item preview is fetched from the project WIT API on a Files page', async () => {
        setWindowLocation(FILES);
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ fields: { 'System.Title': 'T', 'System.State': 'Active', 'System.WorkItemType': 'Bug' } }),
        });
        vi.stubGlobal('fetch', fetchMock);
        try {
            const preview = await fetchAdoWorkItemPreview('123');
            expect(fetchMock.mock.calls[0][0]).toBe(
                'https://dev.azure.com/org/Proj%20X/_apis/wit/workitems/123?api-version=7.1',
            );
            expect(preview).toMatchObject({ id: '123', title: 'T', state: 'Active', workItemType: 'Bug' });
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
