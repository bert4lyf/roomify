import puter from "@heyputer/puter.js";
import {getOrCreateHostingConfig, uploadImageToHosting} from "./puter.hosting";
import {isHostedUrl} from "./utils";
import {PUTER_WORKER_URL} from "./constants";

const LOCAL_PROJECTS_KEY = "roomify_projects_v1";

const safeParseJson = <T>(value: string | null): T | null => {
    if (!value) return null;
    try {
        return JSON.parse(value) as T;
    } catch {
        return null;
    }
};

const loadLocalProjects = (): DesignItem[] => {
    if (typeof window === "undefined") return [];

    const raw = window.localStorage.getItem(LOCAL_PROJECTS_KEY);
    const parsed = safeParseJson<DesignItem[]>(raw);

    return Array.isArray(parsed) ? parsed : [];
};

const saveLocalProjects = (projects: DesignItem[]) => {
    if (typeof window === "undefined") return;

    try {
        window.localStorage.setItem(LOCAL_PROJECTS_KEY, JSON.stringify(projects));
    } catch {
        // ignore storage errors (privacy mode, quota, etc.)
    }
};

const upsertLocalProject = (project: DesignItem) => {
    const projects = loadLocalProjects();
    const index = projects.findIndex((p) => p.id === project.id);

    if (index >= 0) {
        projects[index] = project;
    } else {
        projects.unshift(project);
    }

    saveLocalProjects(projects);
};

const getLocalProjectById = (id: string): DesignItem | null => {
    const projects = loadLocalProjects();
    return projects.find((p) => p.id === id) ?? null;
};

export const signIn = async () => await puter.auth.signIn();

export const signOut = () => puter.auth.signOut();

export const getCurrentUser = async () => {
    try {
        return await puter.auth.getUser();
    } catch {
        return null;
    }
}

export const createProject = async ({ item, visibility = "private" }: CreateProjectParams): Promise<DesignItem | null | undefined> => {
    const storeLocally = (project: DesignItem) => {
        upsertLocalProject(project);
        return project;
    };

    if (!PUTER_WORKER_URL) {
        console.warn('Missing VITE_PUTER_WORKER_URL; using local storage fallback for projects.');
        return storeLocally(item);
    }

    const projectId = item.id;

    const hosting = await getOrCreateHostingConfig();

    const hostedSource = projectId
        ? await uploadImageToHosting({ hosting, url: item.sourceImage, projectId, label: 'source' })
        : null;

    const hostedRender = projectId && item.renderedImage
        ? await uploadImageToHosting({ hosting, url: item.renderedImage, projectId, label: 'rendered' })
        : null;

    const resolvedSource = hostedSource?.url || (isHostedUrl(item.sourceImage)
        ? item.sourceImage
        : '');

    if (!resolvedSource) {
        console.warn('Failed to host source image, saving locally only.');
        return storeLocally(item);
    }

    const resolvedRender = hostedRender?.url
        ? hostedRender.url
        : item.renderedImage && isHostedUrl(item.renderedImage)
            ? item.renderedImage
            : undefined;

    const {
        sourcePath: _sourcePath,
        renderedPath: _renderedPath,
        publicPath: _publicPath,
        ...rest
    } = item;

    const payload = {
        ...rest,
        sourceImage: resolvedSource,
        renderedImage: resolvedRender,
    };

    try {
        const response = await puter.workers.exec(`${PUTER_WORKER_URL}/api/projects/save`, {
            method: 'POST',
            body: JSON.stringify({
                project: payload,
                visibility,
            }),
        });

        if (!response.ok) {
            console.error('Failed to save the project', await response.text());
            return storeLocally(item);
        }

        const data = (await response.json()) as { project?: DesignItem | null };

        const project = data?.project ?? item;
        return storeLocally(project);
    } catch (e) {
        console.log('Failed to save project', e);
        return storeLocally(item);
    }
}

export const getProjects = async () => {
    const local = loadLocalProjects();

    if (!PUTER_WORKER_URL) {
        console.warn('Missing VITE_PUTER_WORKER_URL; using local storage fallback for project list.');
        return local;
    }

    try {
        const response = await puter.workers.exec(`${PUTER_WORKER_URL}/api/projects/list`, { method: 'GET' });

        if (!response.ok) {
            console.error('Failed to fetch history', await response.text());
            return local;
        }

        const data = (await response.json()) as { projects?: DesignItem[] | null };
        const remote = Array.isArray(data?.projects) ? data.projects : [];

        // Merge remote repo with local projects (keep local newer projects)
        const combined = [...local];
        for (const project of remote) {
            if (!combined.some((p) => p.id === project.id)) {
                combined.push(project);
            }
        }

        return combined;
    } catch (e) {
        console.error('Failed to get projects', e);
        return local;
    }
}

export const getProjectById = async ({ id }: { id: string }) => {
    const local = getLocalProjectById(id);

    if (!PUTER_WORKER_URL) {
        console.warn('Missing VITE_PUTER_WORKER_URL; using local storage fallback for project fetch.');
        return local;
    }

    console.log('Fetching project with ID:', id);

    try {
        const response = await puter.workers.exec(
            `${PUTER_WORKER_URL}/api/projects/get?id=${encodeURIComponent(id)}`,
            { method: 'GET' },
        );

        console.log('Fetch project response:', response);

        if (!response.ok) {
            console.error('Failed to fetch project:', await response.text());
            return local;
        }

        const data = (await response.json()) as {
            project?: DesignItem | null;
        };

        const project = data?.project ?? null;

        if (project) {
            upsertLocalProject(project);
        }

        return project ?? local;
    } catch (error) {
        console.error('Failed to fetch project:', error);
        return local;
    }
};
